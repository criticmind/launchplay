import { createHash } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Catalog, CatalogEntry, CatalogInfo, CatalogPreview, CatalogRef, CatalogSource, GameManifest, SecurityClaim } from '../../shared/types'
import { hashesOf } from '../../shared/security'
import { CatalogIndex, type SourceRow } from './catalog-index'
import { fetchDocument, fetchFirst } from './documents'
import { cacheImage, urlKey } from './media'
import type { Fetcher } from './net'
import { loadDescriptions } from './texts'
import { hostName, META_FILES, parseCatalog, parseManifest, type ParsedCatalog } from './schema'
import { safeSegment, type Storage } from './storage'

const MIN_REFRESH_MS = 5 * 60 * 1000
const MAX_REFRESH_MS = 7 * 24 * 60 * 60 * 1000

export interface CatalogsOptions {
  /** How often a catalog is re-fetched when it does not say (source.refresh). Default: 1 hour. */
  refreshMs?: number
}

/** A game's metadata document as fetched, before media caching. */
export interface ResolvedManifest {
  /** The document as written by the catalog or the game's author (stored as manifest.source.json). */
  raw: unknown
  /** URL the document was read from (links in it are relative to it); for inline games, catalog URL + #id. */
  url: string
  manifest: GameManifest
  /** sha256 of the description files read with it, by URL (see texts.ts); absent when it has none. */
  texts?: Record<string, string>
}

/**
 * Connected catalogs. Sources and their games live in the local index (index.db); posters,
 * icons and banners are cached in catalogs/<id>/media/. Catalogs are refreshed in the
 * background: remote ones every `refresh` seconds (or refreshMs), local files when they change.
 */
export class Catalogs {
  private index!: CatalogIndex
  private syncing = new Map<string, Promise<CatalogSource>>()

  constructor(
    private storage: Storage,
    private fetcher: Fetcher,
    private opts: CatalogsOptions = {}
  ) {}

  async load(): Promise<void> {
    await this.storage.ensureDir(this.storage.root)
    this.index = new CatalogIndex(this.storage.path('index.db'))
    await this.migrateLegacy()
    // A sync interrupted by quitting the app must not stay "syncing" forever.
    for (const s of this.index.sources())
      if (s.status === 'syncing') this.index.saveSource({ ...s, status: s.lastSyncedAt ? 'ok' : 'error' })
  }

  close() {
    this.index?.close()
  }

  list(): CatalogSource[] {
    return this.index.sources().map(publicSource)
  }

  source(id: string): CatalogSource | undefined {
    const s = this.index.source(id)
    return s && publicSource(s)
  }

  get(id: string): Catalog | null {
    const s = this.index.source(id)
    if (!s) return null
    const info = s.info ?? { name: s.name }
    return {
      schema: 'launchplay.catalog/v2',
      id: s.id,
      name: info.name,
      description: info.description,
      info,
      updatedAt: s.updatedAt ?? s.lastSyncedAt ?? s.addedAt,
      games: this.index.entries(id),
      ...(s.catalogs?.length ? { catalogs: s.catalogs } : {})
    }
  }

  /**
   * Fetches a catalog without connecting it, for a look first: its info, the first `limit`
   * games (completed from their metadata where needed) and its links to other catalogs.
   * Pictures are cached in cache/previews/, which is replaced on every preview.
   */
  async preview(input: string, limit = 12): Promise<CatalogPreview> {
    const url = normalizeUrl(input)
    const doc = (await fetchDocument(this.fetcher, url))!
    const parsed = parseCatalog(doc.data, url)
    const dir = this.storage.path('cache', 'previews', urlKey(url))
    await this.storage.remove(dir)
    const games = await this.completeEntries(parsed.games.slice(0, limit), dir, `preview ${url}`)
    const connected = this.index.sources().find((s) => s.url === url)
    const catalogs = await this.cacheRefs(parsed.catalogs, dir)
    return {
      url,
      catalog: {
        schema: 'launchplay.catalog/v2',
        id: parsed.id,
        name: parsed.info.name,
        description: parsed.info.description,
        info: await this.cacheInfo(parsed.info, dir),
        updatedAt: parsed.updatedAt,
        games,
        ...(catalogs.length ? { catalogs } : {})
      },
      gameCount: parsed.games.length,
      ...(connected ? { connectedId: connected.id } : {})
    }
  }

  entry(catalogId: string, gameId: string): CatalogEntry | undefined {
    return this.index.entry(catalogId, gameId)
  }

  allEntries() {
    return this.index.allEntries()
  }

  /** Fetches and validates the catalog first, so a bad link is reported without being saved. */
  async add(input: string): Promise<CatalogSource> {
    const url = normalizeUrl(input)
    const existing = this.index.sources().find((s) => s.url === url)
    if (existing) return publicSource(existing)
    const kind = url.startsWith('file:') ? 'file' : 'remote'
    const mtime = kind === 'file' ? await fileMtime(url) : undefined
    const doc = (await fetchDocument(this.fetcher, url))!
    const parsed = parseCatalog(doc.data, url)
    const src: SourceRow = {
      id: this.uniqueId(parsed.id || (kind === 'file' ? fileStem(url) : hostName(url))),
      url,
      kind,
      name: parsed.info.name,
      enabled: true,
      gameCount: parsed.games.length,
      status: 'syncing',
      addedAt: new Date().toISOString()
    }
    this.index.saveSource(src)
    return this.store(src, parsed, { hash: sha(doc.text), etag: doc.etag, lastModified: doc.lastModified, fileMtime: mtime })
  }

  async remove(id: string): Promise<void> {
    this.index.removeSource(id)
    await this.storage.remove(this.storage.catalogDir(id))
  }

  /**
   * Re-fetches a catalog. On failure the previous copy is kept and the error is recorded.
   * Without `force`, an unchanged document (304, same content) only moves the next refresh.
   */
  sync(id: string, onChange?: (src: CatalogSource) => void, opts: { force?: boolean } = {}): Promise<CatalogSource> {
    const running = this.syncing.get(id)
    if (running) return running
    const p = this.doSync(id, onChange, opts).finally(() => this.syncing.delete(id))
    this.syncing.set(id, p)
    return p
  }

  private async doSync(id: string, onChange: ((src: CatalogSource) => void) | undefined, opts: { force?: boolean }): Promise<CatalogSource> {
    const src = this.index.source(id)
    if (!src) throw new Error(`Unknown catalog ${id}`)
    this.index.saveSource({ ...src, status: 'syncing' })
    onChange?.(publicSource({ ...src, status: 'syncing' }))
    const now = new Date().toISOString()
    try {
      const mtime = src.kind === 'file' ? await fileMtime(src.url) : undefined
      const doc = await fetchDocument(this.fetcher, src.url, opts.force ? undefined : { etag: src.etag, lastModified: src.lastModified })
      const hash = doc && sha(doc.text)
      // Games whose metadata could not be read last time are tried again even if the catalog did not change.
      const retry = this.index.entries(id).some((e) => e.unresolved)
      if (!retry && (!doc || (!opts.force && hash === src.contentHash && src.lastSyncedAt))) {
        const next: SourceRow = { ...src, status: 'ok', lastCheckedAt: now, lastSyncedAt: now, fileMtime: mtime ?? src.fileMtime }
        delete next.error
        next.nextSyncAt = this.nextSync(next, now)
        this.index.saveSource(next)
        return publicSource(next)
      }
      const fresh = doc ?? (await fetchDocument(this.fetcher, src.url))!
      return await this.store(src, parseCatalog(fresh.data, src.url), { hash: sha(fresh.text), etag: fresh.etag, lastModified: fresh.lastModified, fileMtime: mtime })
    } catch (e) {
      const failed: SourceRow = { ...src, status: 'error', error: (e as Error).message, lastCheckedAt: now }
      failed.nextSyncAt = this.nextSync(failed, now)
      this.index.saveSource(failed)
      return publicSource(failed)
    }
  }

  /** Sources whose refresh is due: remote ones by time, local files also when the file changed. */
  async due(now = Date.now()): Promise<string[]> {
    const out: string[] = []
    for (const s of this.index.sources()) {
      if (!s.enabled || this.syncing.has(s.id)) continue
      if (s.kind === 'file') {
        const m = await fileMtime(s.url)
        if (m !== undefined && m !== s.fileMtime) {
          out.push(s.id)
          continue
        }
      }
      if (s.nextSyncAt ? Date.parse(s.nextSyncAt) <= now : !s.lastSyncedAt) out.push(s.id)
    }
    return out
  }

  /**
   * Reads an entry's metadata (manifest file, inline game, folder or GitHub folder) and validates it.
   * Description files are read too, unless `texts` is false (a catalog sync needs only titles and art).
   */
  async resolve(entry: CatalogEntry, opts: { texts?: boolean } = {}): Promise<ResolvedManifest> {
    const ref = entry.ref
    let raw: unknown
    let url: string
    if (ref.kind === 'inline') {
      raw = ref.game
      url = `${ref.base.split('#')[0]}#${encodeURIComponent(entry.id)}`
    } else if (ref.kind === 'manifest') {
      raw = (await fetchDocument(this.fetcher, ref.url))!.data
      url = ref.url
    } else {
      const doc = await fetchFirst(this.fetcher, ref.url, ref.meta ? [ref.meta] : META_FILES)
      raw = doc.data
      url = doc.url
    }
    // Inside a game folder the id may be left out: the catalog entry names the game.
    const data = raw && typeof raw === 'object' && !Array.isArray(raw) && !('id' in raw) ? { ...raw, id: entry.id } : raw
    const manifest = parseManifest(data, url)
    if (manifest.id !== entry.id) throw new Error(`Manifest id "${manifest.id}" does not match catalog entry "${entry.id}"`)
    if (opts.texts === false) return { raw, url, manifest: withClaims(manifest, entry.security) }
    const loaded = await loadDescriptions(this.fetcher, manifest)
    return { raw, url, manifest: withClaims(loaded.manifest, entry.security), ...(Object.keys(loaded.files).length ? { texts: loaded.files } : {}) }
  }

  /** Completes entries from their metadata where the catalog omits title/poster, caches art, saves. */
  private async store(
    src: SourceRow,
    parsed: ParsedCatalog,
    doc: { hash: string; etag?: string; lastModified?: string; fileMtime?: number }
  ): Promise<CatalogSource> {
    const dir = join(this.storage.catalogDir(src.id), 'media')
    const games = await this.completeEntries(parsed.games, dir, `catalog ${src.id}`)
    const info = await this.cacheInfo(parsed.info, dir)
    const catalogs = await this.cacheRefs(parsed.catalogs, dir)
    this.index.replaceEntries(src.id, games)
    const now = new Date().toISOString()
    const next: SourceRow = {
      ...src,
      name: info.name,
      icon: info.icon,
      info,
      catalogs,
      updatedAt: parsed.updatedAt,
      gameCount: games.length,
      status: 'ok',
      lastSyncedAt: now,
      lastCheckedAt: now,
      etag: doc.etag,
      lastModified: doc.lastModified,
      contentHash: doc.hash,
      fileMtime: doc.fileMtime
    }
    delete next.error
    if (!next.icon) delete next.icon
    next.nextSyncAt = this.nextSync(next, now)
    this.index.saveSource(next)
    return publicSource(next)
  }

  /** Completes entries from their metadata where the catalog omits title/poster, and caches posters. */
  private completeEntries(entries: CatalogEntry[], dir: string, where: string): Promise<CatalogEntry[]> {
    return mapLimit(entries, 4, async (e) => {
      let entry = e
      // Claims about a file hash can only be matched against the builds, which are in the metadata.
      if (!e.title || !e.poster || !e.genres || e.security?.some((c) => c.sha256)) {
        try {
          const { manifest: m } = await this.resolve(e, { texts: false })
          const hashes = hashesOf(m.builds)
          const titles = e.titles ?? titlesOf(m)
          entry = { ...e, title: e.title ?? m.title, ...(titles ? { titles } : {}), poster: e.poster ?? m.media.poster, genres: e.genres ?? m.genres, ...(e.security ? { buildHashes: hashes } : {}) }
        } catch (err) {
          console.warn(`[${where}] ${e.id}: ${(err as Error).message}`)
          entry = { ...e, unresolved: (err as Error).message }
        }
      }
      if (entry.poster) entry = { ...entry, poster: await cacheImage(this.storage, this.fetcher, entry.poster, dir, urlKey(entry.poster)) }
      return { ...entry, title: entry.title ?? e.id }
    })
  }

  private async cacheInfo(info: CatalogInfo, dir: string): Promise<CatalogInfo> {
    const out = { ...info }
    for (const key of ['icon', 'poster', 'banner'] as const) {
      const link = out[key]
      if (link) out[key] = await cacheImage(this.storage, this.fetcher, link, dir, `${key}-${urlKey(link)}`)
    }
    return out
  }

  private cacheRefs(refs: CatalogRef[], dir: string): Promise<CatalogRef[]> {
    return mapLimit(refs, 4, async (r) => {
      const out = { ...r }
      if (out.icon) out.icon = await cacheImage(this.storage, this.fetcher, out.icon, dir, `ref-icon-${urlKey(out.icon)}`)
      if (out.poster) out.poster = await cacheImage(this.storage, this.fetcher, out.poster, dir, `ref-poster-${urlKey(out.poster)}`)
      return out
    })
  }

  private nextSync(s: SourceRow, from: string): string | undefined {
    const wanted = s.info?.refresh ? s.info.refresh * 1000 : (this.opts.refreshMs ?? 60 * 60 * 1000)
    if (!Number.isFinite(wanted)) return undefined
    const ms = Math.min(MAX_REFRESH_MS, Math.max(MIN_REFRESH_MS, wanted))
    return new Date(Date.parse(from) + ms).toISOString()
  }

  private uniqueId(base: string): string {
    const slug = safeSegment(base.toLowerCase())
    let id = slug
    for (let i = 2; this.index.source(id); i++) id = `${slug}-${i}`
    return id
  }

  /**
   * Before the index existed, catalogs were kept as catalogs/<id>/source.json + catalog.json.
   * They are moved into the index once; their cached media stays where it is.
   */
  private async migrateLegacy() {
    for (const dir of await this.storage.list(this.storage.path('catalogs'))) {
      const base = this.storage.catalogDir(dir)
      type Legacy = { id: string; url: string; name: string; enabled?: boolean; lastSyncedAt?: string; gameCount?: number; status?: string; error?: string }
      const old = await this.storage.readJson<Legacy>(join(base, 'source.json'))
      if (!old) continue
      if (!this.index.source(old.id)) {
        type LegacyCatalog = { description?: string; maintainer?: string; homepage?: string; updatedAt?: string; games?: { id: string; manifest: string; title?: string; poster?: string; genres?: string[] }[] }
        const cat = await this.storage.readJson<LegacyCatalog>(join(base, 'catalog.json'))
        const entries: CatalogEntry[] = (cat?.games ?? []).map((g) => ({
          id: g.id,
          ref: { kind: 'manifest', url: g.manifest },
          ...(g.title ? { title: g.title } : {}),
          ...(g.poster ? { poster: g.poster } : {}),
          ...(g.genres ? { genres: g.genres } : {})
        }))
        const info = {
          name: old.name,
          ...(cat?.description ? { description: cat.description } : {}),
          ...(cat?.homepage ? { homepage: cat.homepage } : {}),
          ...(cat?.maintainer ? { maintainer: { name: cat.maintainer } } : {})
        }
        this.index.saveSource({
          id: old.id,
          url: old.url,
          kind: old.url.startsWith('file:') ? 'file' : 'remote',
          name: old.name,
          enabled: old.enabled !== false,
          status: old.status === 'error' ? 'error' : 'ok',
          ...(old.error ? { error: old.error } : {}),
          info,
          ...(cat?.updatedAt ? { updatedAt: cat.updatedAt } : {}),
          gameCount: entries.length,
          ...(old.lastSyncedAt ? { lastSyncedAt: old.lastSyncedAt } : {}),
          // Refreshed right away, which also fills in the new fields.
          nextSyncAt: new Date(0).toISOString(),
          addedAt: old.lastSyncedAt ?? new Date().toISOString()
        })
        this.index.replaceEntries(old.id, entries)
      }
      await this.storage.remove(join(base, 'source.json'))
      await this.storage.remove(join(base, 'catalog.json'))
    }
  }
}

/** Adds the catalog's claims to the manifest's own; claims never replace each other. */
export function withClaims(m: GameManifest, claims: SecurityClaim[] | undefined): GameManifest {
  if (!claims?.length) return m
  const all = [...(m.security ?? [])]
  for (const c of claims) if (!all.some((x) => JSON.stringify(x) === JSON.stringify(c))) all.push(c)
  return { ...m, security: all }
}

function publicSource(s: SourceRow): CatalogSource {
  const out: CatalogSource = {
    id: s.id,
    url: s.url,
    kind: s.kind,
    name: s.name,
    enabled: s.enabled,
    gameCount: s.gameCount,
    status: s.status
  }
  if (s.icon) out.icon = s.icon
  if (s.lastSyncedAt) out.lastSyncedAt = s.lastSyncedAt
  if (s.nextSyncAt) out.nextSyncAt = s.nextSyncAt
  if (s.error) out.error = s.error
  return out
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

async function fileMtime(url: string): Promise<number | undefined> {
  try {
    return (await stat(fileURLToPath(url))).mtimeMs
  } catch {
    return undefined
  }
}

function fileStem(url: string): string {
  const name = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? 'catalog').replace(/\.[^.]+$/, '')
  return name === 'catalog' ? 'local' : name
}

/** Accepts http(s)/file URLs and plain local paths (`/srv/games/catalog.json`, `C:\games\catalog.json`). */
export function normalizeUrl(input: string): string {
  const s = input.trim()
  if (/^(\/|~\/|[a-zA-Z]:[\\/])/.test(s)) return pathToFileURL(s.replace(/^~(?=\/)/, process.env.HOME ?? '~')).href
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`
  let u: URL
  try {
    u = new URL(withScheme)
  } catch {
    throw new Error(`Not a valid link: ${s}`)
  }
  if (!['http:', 'https:', 'file:'].includes(u.protocol)) throw new Error(`Unsupported link: ${s}`)
  return u.href
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = Array.from({ length: items.length })
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i])
      }
    })
  )
  return out
}

/** A manifest's titles in other languages, for its catalog entry. */
function titlesOf(m: GameManifest): Record<string, string> | undefined {
  const out = Object.fromEntries(Object.entries(m.locales ?? {}).flatMap(([k, t]) => (t.title ? [[k, t.title]] : [])))
  return Object.keys(out).length ? out : undefined
}
