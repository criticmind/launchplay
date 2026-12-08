import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import type { Catalog, CatalogEntry, CatalogSource } from '../../shared/types'
import { cacheImage, urlKey } from './media'
import { fetchJson, type Fetcher } from './net'
import { hostName, parseCatalog, parseManifest } from './schema'
import { safeSegment, type Storage } from './storage'

/**
 * Connected catalogs: catalogs/<id>/source.json (CatalogSource) and catalogs/<id>/catalog.json
 * (last fetched copy, posters rewritten to cached files, so catalogs browse offline).
 */
export class Catalogs {
  private sources = new Map<string, CatalogSource>()
  private catalogs = new Map<string, Catalog>()

  constructor(
    private storage: Storage,
    private fetcher: Fetcher
  ) {}

  async load(): Promise<void> {
    for (const dir of await this.storage.list(this.storage.path('catalogs'))) {
      const src = await this.storage.readJson<CatalogSource>(join(this.storage.catalogDir(dir), 'source.json'))
      if (!src) continue
      // A sync interrupted by quitting the app must not stay "syncing" forever.
      if (src.status === 'syncing') src.status = src.lastSyncedAt ? 'ok' : 'error'
      this.sources.set(src.id, src)
      const cat = await this.storage.readJson<Catalog>(join(this.storage.catalogDir(dir), 'catalog.json'))
      if (cat) this.catalogs.set(src.id, cat)
    }
  }

  list(): CatalogSource[] {
    return [...this.sources.values()].map((s) => structuredClone(s))
  }

  source(id: string): CatalogSource | undefined {
    return this.sources.get(id)
  }

  get(id: string): Catalog | null {
    const c = this.catalogs.get(id)
    return c ? structuredClone(c) : null
  }

  entry(catalogId: string, gameId: string): CatalogEntry | undefined {
    return this.catalogs.get(catalogId)?.games.find((g) => g.id === gameId)
  }

  /** Fetches and validates the catalog first, so a bad link is reported without being saved. */
  async add(input: string): Promise<CatalogSource> {
    const url = normalizeUrl(input)
    const existing = [...this.sources.values()].find((s) => s.url === url)
    if (existing) return structuredClone(existing)
    const raw = parseCatalog(await fetchJson(this.fetcher, url), url)
    const id = this.uniqueId(raw.id || hostName(url))
    const src: CatalogSource = { id, url, name: raw.name, enabled: true, gameCount: raw.games.length, status: 'syncing' }
    this.sources.set(id, src)
    await this.saveSource(src)
    return this.store(src, raw)
  }

  async remove(id: string): Promise<void> {
    this.sources.delete(id)
    this.catalogs.delete(id)
    await this.storage.remove(this.storage.catalogDir(id))
  }

  /** Re-fetches a catalog. On failure the previous copy is kept and the error is recorded. */
  async sync(id: string, onChange?: (src: CatalogSource) => void): Promise<CatalogSource> {
    const src = this.sources.get(id)
    if (!src) throw new Error(`Unknown catalog ${id}`)
    src.status = 'syncing'
    onChange?.(structuredClone(src))
    try {
      const raw = parseCatalog(await fetchJson(this.fetcher, src.url), src.url)
      return await this.store(src, raw)
    } catch (e) {
      src.status = 'error'
      src.error = (e as Error).message
      await this.saveSource(src)
      return structuredClone(src)
    }
  }

  /** Completes entries from their manifests where the catalog omits title/poster, caches posters, saves. */
  private async store(src: CatalogSource, raw: Catalog): Promise<CatalogSource> {
    const dir = this.storage.catalogDir(src.id)
    const games = await mapLimit(raw.games, 4, async (e) => {
      let entry = e
      if (!e.title || !e.poster || !e.genres) {
        try {
          const m = parseManifest(await fetchJson(this.fetcher, e.manifest), e.manifest)
          entry = { ...e, title: e.title ?? m.title, poster: e.poster ?? m.media.poster, genres: e.genres ?? m.genres }
        } catch (err) {
          console.warn(`[catalog ${src.id}] ${e.manifest}: ${(err as Error).message}`)
        }
      }
      if (entry.poster) entry = { ...entry, poster: await cacheImage(this.storage, this.fetcher, entry.poster, join(dir, 'media'), urlKey(entry.poster)) }
      return { ...entry, title: entry.title ?? e.id }
    })
    const catalog: Catalog = { ...raw, id: src.id, games }
    await this.storage.writeJson(join(dir, 'catalog.json'), catalog)
    this.catalogs.set(src.id, catalog)
    Object.assign(src, { name: raw.name, gameCount: games.length, status: 'ok', lastSyncedAt: new Date().toISOString() })
    delete src.error
    await this.saveSource(src)
    return structuredClone(src)
  }

  private saveSource(src: CatalogSource) {
    return this.storage.writeJson(join(this.storage.catalogDir(src.id), 'source.json'), src)
  }

  private uniqueId(base: string): string {
    const slug = safeSegment(base.toLowerCase())
    let id = slug
    for (let i = 2; this.sources.has(id); i++) id = `${slug}-${i}`
    return id
  }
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
