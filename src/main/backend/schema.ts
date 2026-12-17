import { splitCommand } from '../../shared/command'
import { normalizeGenres } from '../../shared/genres'
import { LOCALE_KEY } from '../../shared/locales'
import type { CatalogEntry, CatalogInfo, CatalogRef, CatalogLink, GameBuild, GameManifest, GameRef, GameText, LaunchScenario, Platform, SaveLocation, SecurityClaim } from '../../shared/types'

/**
 * Validation of remote documents. Catalogs and manifests come from arbitrary servers,
 * so every field is checked and relative links are resolved against the document URL
 * (a catalog can say `"manifest": "games/foo/manifest.json"`).
 */

export class SchemaError extends Error {}

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function str(o: Obj, key: string, where: string): string {
  const v = o[key]
  if (typeof v !== 'string' || !v.trim()) throw new SchemaError(`${where}: "${key}" must be a non-empty string`)
  return v
}

function optStr(o: Obj, key: string): string | undefined {
  const v = o[key]
  return typeof v === 'string' && v.trim() ? v : undefined
}

function strList(o: Obj, key: string): string[] {
  const v = o[key]
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []
}

/** Resolves `ref` against `base`; only http(s) and file links are accepted. */
export function resolveUrl(ref: string, base: string): string {
  let u: URL
  try {
    u = new URL(ref, base)
  } catch {
    throw new SchemaError(`Invalid link: ${ref}`)
  }
  if (!['http:', 'https:', 'file:'].includes(u.protocol)) throw new SchemaError(`Unsupported link: ${ref}`)
  return u.href
}

/** Like resolveUrl, but drops a bad optional link instead of rejecting the whole document. */
function optUrl(ref: string | undefined, base: string): string | undefined {
  if (!ref) return undefined
  try {
    return resolveUrl(ref, base)
  } catch {
    return undefined
  }
}

/** A catalog document after validation: what the source says about itself, and its games. */
export interface ParsedCatalog {
  /** Optional id the catalog suggests for itself. */
  id: string
  info: CatalogInfo
  updatedAt: string
  games: CatalogEntry[]
  catalogs: CatalogRef[]
}

const CATALOG_SCHEMAS = ['launchplay.catalog/v1', 'launchplay.catalog/v2']

/**
 * Validates a catalog (docs/catalogs.md). v2 keeps the source's description under `source`;
 * v1 had name/description/maintainer/homepage at the top level, and both are accepted.
 */
export function parseCatalog(data: unknown, url: string): ParsedCatalog {
  if (!isObj(data)) throw new SchemaError('Catalog: expected an object')
  if (data.schema !== undefined && !CATALOG_SCHEMAS.includes(data.schema as string))
    throw new SchemaError(`Catalog: unsupported schema ${JSON.stringify(data.schema)}`)
  if (!Array.isArray(data.games)) throw new SchemaError('Catalog: "games" must be an array')
  const seen = new Set<string>()
  const games: CatalogEntry[] = []
  for (const [i, g] of data.games.entries()) {
    if (!isObj(g)) throw new SchemaError(`Catalog: games[${i}] must be an object`)
    const id = str(g, 'id', `Catalog games[${i}]`)
    if (seen.has(id)) continue
    seen.add(id)
    const security = securityOf(g.security, url)
    const titles = entryTitles(g)
    games.push({
      id,
      ref: gameRefOf(g, url, `Catalog games[${i}] (${id})`),
      title: optStr(g, 'title'),
      ...(titles ? { titles } : {}),
      poster: optUrl(optStr(g, 'poster'), url),
      genres: Array.isArray(g.genres) ? normalizeGenres(strList(g, 'genres')) : undefined,
      ...(security ? { security } : {})
    })
  }
  const src = isObj(data.source) ? data.source : data
  const maintainer = isObj(src.maintainer)
    ? optStr(src.maintainer, 'name') && {
        name: optStr(src.maintainer, 'name')!,
        url: optUrl(optStr(src.maintainer, 'url'), url),
        email: optStr(src.maintainer, 'email')
      }
    : optStr(src, 'maintainer') && { name: optStr(src, 'maintainer')! }
  const links: CatalogLink[] = (Array.isArray(src.links) ? src.links : [])
    .filter(isObj)
    .map((l) => ({ title: optStr(l, 'title') ?? '', url: optUrl(optStr(l, 'url'), url) ?? '', kind: optStr(l, 'kind') }))
    .filter((l) => l.url && !l.url.startsWith('file:'))
    .map((l) => ({ ...l, title: l.title || hostName(l.url), ...(l.kind ? {} : { kind: undefined }) }))
  const refresh = typeof src.refresh === 'number' && src.refresh > 0 ? src.refresh : undefined
  const info: CatalogInfo = clean({
    name: optStr(src, 'name') ?? optStr(data, 'name') ?? hostName(url),
    description: optStr(src, 'description') ?? optStr(data, 'description'),
    icon: optUrl(optStr(src, 'icon'), url),
    poster: optUrl(optStr(src, 'poster'), url),
    banner: optUrl(optStr(src, 'banner'), url),
    homepage: optUrl(optStr(src, 'homepage'), url),
    links: links.length ? links.map(clean) : undefined,
    maintainer: maintainer ? clean(maintainer) : undefined,
    license: optStr(src, 'license'),
    refresh
  })
  return {
    id: optStr(src, 'id') ?? optStr(data, 'id') ?? '',
    info,
    updatedAt: optStr(data, 'updatedAt') ?? optStr(src, 'updatedAt') ?? new Date().toISOString(),
    games,
    catalogs: catalogRefsOf(data.catalogs, url)
  }
}

/** catalogs: links to other catalogs, as strings or objects. Bad links are dropped, not fatal. */
function catalogRefsOf(v: unknown, url: string): CatalogRef[] {
  const out: CatalogRef[] = []
  for (const c of Array.isArray(v) ? v : []) {
    const o: Obj | null = typeof c === 'string' ? { url: c } : isObj(c) ? c : null
    const link = o && optUrl(optStr(o, 'url'), url)
    if (!o || !link || link === url || out.some((r) => r.url === link)) continue
    out.push(
      clean({
        url: link,
        name: optStr(o, 'name') ?? hostName(link),
        description: optStr(o, 'description'),
        icon: optUrl(optStr(o, 'icon'), url),
        poster: optUrl(optStr(o, 'poster'), url)
      })
    )
  }
  return out
}

/** Drops undefined fields, so documents stored in the index stay small and compare equal. */
function clean<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
}

/**
 * Titles of an entry in other languages: `titles: { ru: "…" }`, or `locales: { ru: { title: "…" } }`
 * like in a manifest. Keys that are not locales are dropped.
 */
function entryTitles(g: Obj): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  if (isObj(g.locales)) for (const [k, v] of Object.entries(g.locales)) if (LOCALE_KEY.test(k) && isObj(v) && optStr(v, 'title')) out[k] = optStr(v, 'title')!
  if (isObj(g.titles)) for (const [k, v] of Object.entries(g.titles)) if (LOCALE_KEY.test(k) && typeof v === 'string' && v.trim()) out[k] = v
  return Object.keys(out).length ? out : undefined
}

/** Exactly one of manifest | game | folder | github says where the entry's metadata is. */
function gameRefOf(g: Obj, url: string, where: string): GameRef {
  const keys = (['manifest', 'game', 'folder', 'github'] as const).filter((k) => g[k] !== undefined)
  if (keys.length !== 1) throw new SchemaError(`${where}: needs exactly one of "manifest", "game", "folder" or "github"`)
  const meta = optStr(g, 'meta')
  if (meta !== undefined && !META_FILE.test(meta)) throw new SchemaError(`${where}: "meta" must be a file name like meta.yaml`)
  switch (keys[0]) {
    case 'manifest': {
      // A manifest in a GitHub repository may be linked as a github.com page or as github:owner/repo/file.json.
      const link = str(g, 'manifest', where)
      return { kind: 'manifest', url: gitHubFileUrl(link) ?? resolveUrl(link, url) }
    }
    case 'game':
      if (!isObj(g.game)) throw new SchemaError(`${where}: "game" must be an object (the full manifest)`)
      return { kind: 'inline', base: url, game: g.game }
    case 'folder': {
      const link = str(g, 'folder', where)
      // A github.com folder link is read like a "github" entry.
      if (/^(github:|https?:\/\/(www\.)?github\.com\/)/i.test(link)) return { ...parseGitHubRef(link), ...(meta ? { meta } : {}) }
      return { kind: 'folder', url: folderUrl(resolveUrl(link, url)), ...(meta ? { meta } : {}) }
    }
    case 'github': {
      const link = str(g, 'github', where)
      // A path that ends with a document name is the manifest file itself, not a folder.
      const file = gitHubFileUrl(link.includes(':') || link.includes('github.com') ? link : `github:${link}`)
      if (file) return { kind: 'manifest', url: file }
      return { ...parseGitHubRef(link), ...(meta ? { meta } : {}) }
    }
  }
}

const META_FILE = /^[\w.-]+\.(json|ya?ml|toml)$/i
const DOC_FILE = /\.(json|ya?ml|toml)$/i

/**
 * A manifest file in a GitHub repository, as a raw.githubusercontent.com link:
 *   https://github.com/owner/repo/blob/<ref>/path/game.yaml (or /raw/),
 *   github:owner/repo/path/game.yaml[@ref] (default branch without a ref).
 * Undefined for anything else, folders included.
 */
export function gitHubFileUrl(input: string): string | undefined {
  const s = input.trim()
  const web = s.match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+?)\/?(?:[?#].*)?$/)
  if (web) return DOC_FILE.test(web[3]) ? `https://raw.githubusercontent.com/${web[1]}/${web[2]}/${web[3]}` : undefined
  if (!/^github:/i.test(s)) return undefined
  const at = s.lastIndexOf('@')
  const path = at > 0 ? s.slice(0, at) : s
  if (!DOC_FILE.test(path)) return undefined
  const gh = parseGitHubRef(s)
  // parseGitHubRef reads the file as a folder: drop the trailing slash.
  return gh.path ? gh.url.replace(/\/$/, '') : undefined
}

/** Names tried, in order, in a game folder that does not name its metadata file. */
export const META_FILES = ['meta.json', 'meta.yaml', 'meta.yml', 'meta.toml']

function folderUrl(u: string): string {
  return u.endsWith('/') ? u : `${u}/`
}

/**
 * GitHub folder references:
 *   owner/repo, owner/repo/sub/folder, owner/repo/sub/folder@v1.2,
 *   github:owner/repo@main, https://github.com/owner/repo/tree/<ref>/sub/folder.
 * Without a ref the default branch (HEAD) is used. Files are read from raw.githubusercontent.com.
 */
export function parseGitHubRef(input: string): Extract<GameRef, { kind: 'github' }> {
  let s = input.trim().replace(/^github:/, '')
  let ref: string | undefined
  const web = s.match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)(?:\/(?:tree|blob)\/([^/]+)(\/[^#?]*)?)?\/?$/)
  if (web) {
    ref = web[3]
    s = `${web[1]}/${web[2].replace(/\.git$/, '')}${web[4] ?? ''}`
  } else {
    const at = s.lastIndexOf('@')
    if (at > 0) {
      ref = s.slice(at + 1)
      s = s.slice(0, at)
    }
  }
  const parts = s.split('/').filter(Boolean)
  const NAME = /^[A-Za-z0-9_.-]+$/
  if (parts.length < 2 || !parts.every((p) => NAME.test(p) && p !== '..' && p !== '.') || (ref !== undefined && !/^[\w./-]+$/.test(ref)))
    throw new SchemaError(`Not a GitHub folder: ${input} (expected owner/repo[/path][@ref])`)
  const [owner, repo, ...path] = parts
  const encRef = (ref ?? 'HEAD').split('/').map(encodeURIComponent).join('/')
  const pathPart = path.length ? `${path.join('/')}/` : ''
  return {
    kind: 'github',
    repo: `${owner}/${repo}`,
    path: path.join('/'),
    ...(ref ? { ref } : {}),
    url: `https://raw.githubusercontent.com/${owner}/${repo}/${encRef}/${pathPart}`
  }
}

const RESULTS = ['clean', 'warning', 'malicious'] as const

/** security: a claim or a list of claims. Malformed claims are dropped. */
export function securityOf(v: unknown, url: string): SecurityClaim[] | undefined {
  const list = Array.isArray(v) ? v : isObj(v) ? [v] : []
  const out: SecurityClaim[] = []
  for (const c of list) {
    if (!isObj(c)) continue
    const result = RESULTS.find((r) => r === c.result)
    const scanner = optStr(c, 'scanner')
    if (!result || !scanner) continue
    const sha = optStr(c, 'sha256')?.toLowerCase()
    out.push(
      clean({
        scanner,
        result,
        scannedAt: optStr(c, 'scannedAt'),
        report: optUrl(optStr(c, 'report'), url),
        sha256: sha && /^[0-9a-f]{64}$/.test(sha) ? sha : undefined,
        note: optStr(c, 'note')
      })
    )
  }
  return out.length ? out : undefined
}

const PLATFORMS: Platform[] = ['macos', 'windows', 'linux']
/** Any platform id: a desktop OS or another system ("dos", "sega-genesis", "ps1"). */
const PLATFORM_ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const PLUGIN_ID = /^[a-z0-9][a-z0-9._-]{1,63}$/

export function parseManifest(data: unknown, url: string): GameManifest {
  if (!isObj(data)) throw new SchemaError('Manifest: expected a JSON object')
  if (data.schema !== undefined && data.schema !== 'launchplay.game/v1')
    throw new SchemaError(`Manifest: unsupported schema ${JSON.stringify(data.schema)}`)
  const id = str(data, 'id', 'Manifest')
  const where = `Manifest ${id}`
  const media = isObj(data.media) ? data.media : {}
  const poster = optStr(media, 'poster')
  const hero = optStr(media, 'hero') ?? poster
  if (!poster || !hero) throw new SchemaError(`${where}: "media.poster" is required`)

  const builds: GameBuild[] = []
  for (const b of Array.isArray(data.builds) ? data.builds : []) {
    if (!isObj(b) || typeof b.platform !== 'string' || !PLATFORM_ID.test(b.platform)) continue
    const bUrl = optStr(b, 'url')
    const executable = optStr(b, 'executable')
    if (!bUrl || !executable) continue
    const install = optStr(b, 'install')
    const runner = optStr(b, 'runner')
    builds.push({
      platform: b.platform,
      ...(install && PLATFORM_ID.test(install) ? { install } : {}),
      ...(runner && PLUGIN_ID.test(runner) ? { runner } : {}),
      ...scenariosOf(b, 'launch'),
      ...scenariosOf(b, 'setup'),
      ...scenariosOf(b, 'update'),
      arch: (['x64', 'arm64', 'universal'] as const).find((a) => a === b.arch),
      version: optStr(b, 'version') ?? '1.0',
      url: resolveUrl(bUrl, url),
      sizeBytes: typeof b.sizeBytes === 'number' && b.sizeBytes >= 0 ? b.sizeBytes : 0,
      sha256: optStr(b, 'sha256'),
      executable,
      args: argList(b.args),
      ...(securityOf(b.security, url) ? { security: securityOf(b.security, url) } : {})
    })
  }

  const saves: SaveLocation[] = []
  for (const s of Array.isArray(data.saves) ? data.saves : []) {
    if (!isObj(s)) continue
    const platform = s.platform === 'all' || PLATFORMS.includes(s.platform as Platform) ? (s.platform as SaveLocation['platform']) : 'all'
    const path = optStr(s, 'path')
    if (path) saves.push({ platform, path })
  }

  const videos = (Array.isArray(media.videos) ? media.videos : [])
    .filter(isObj)
    .map((v) => ({ title: optStr(v, 'title') ?? 'Video', url: optUrl(optStr(v, 'url'), url), thumbnail: optUrl(optStr(v, 'thumbnail'), url) }))
    .filter((v): v is { title: string; url: string; thumbnail: string | undefined } => !!v.url)
    .map((v) => (v.thumbnail ? v : { title: v.title, url: v.url }))

  const players = isObj(data.players) && typeof data.players.min === 'number' && typeof data.players.max === 'number'
    ? { min: data.players.min, max: data.players.max, ...(typeof data.players.online === 'boolean' ? { online: data.players.online } : {}) }
    : undefined

  return {
    schema: 'launchplay.game/v1',
    id,
    title: str(data, 'title', where),
    tagline: optStr(data, 'tagline'),
    description: optStr(data, 'description') ?? '',
    descriptionFile: optUrl(optStr(data, 'descriptionFile'), url),
    locales: localesOf(data.locales, url),
    developer: optStr(data, 'developer') ?? '',
    publisher: optStr(data, 'publisher'),
    releaseDate: optStr(data, 'releaseDate'),
    genres: normalizeGenres(strList(data, 'genres')),
    tags: Array.isArray(data.tags) ? strList(data, 'tags') : undefined,
    ageRating: optStr(data, 'ageRating'),
    players,
    website: optUrl(optStr(data, 'website'), url),
    media: {
      poster: resolveUrl(poster, url),
      hero: resolveUrl(hero, url),
      logo: optUrl(optStr(media, 'logo'), url),
      screenshots: strList(media, 'screenshots').map((s) => optUrl(s, url)).filter((s): s is string => !!s),
      videos: videos.length ? videos : undefined,
      accentColor: optStr(media, 'accentColor')
    },
    builds,
    saves: saves.length ? saves : undefined,
    security: securityOf(data.security, url)
  }
}

/** locales: texts by locale key. Unknown keys and empty entries are dropped, not fatal. */
function localesOf(v: unknown, url: string): Record<string, GameText> | undefined {
  if (!isObj(v)) return undefined
  const out: Record<string, GameText> = {}
  for (const [key, raw] of Object.entries(v)) {
    if (!LOCALE_KEY.test(key) || !isObj(raw)) continue
    const t: GameText = clean({
      title: optStr(raw, 'title'),
      tagline: optStr(raw, 'tagline'),
      description: optStr(raw, 'description'),
      descriptionFile: optUrl(optStr(raw, 'descriptionFile'), url)
    })
    if (Object.keys(t).length) out[key.replace(/_/g, '-')] = t
  }
  return Object.keys(out).length ? out : undefined
}

const SCENARIO_KEY = /^(\*|(macos|windows|linux)(-(x64|arm64))?)$/

/** Arguments as a list, or a command-line string split like a shell does. */
function argList(v: unknown): string[] | undefined {
  if (typeof v === 'string') return splitCommand(v)
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined
}

/** build.launch / build.setup / build.update: scenarios by host. Unknown keys and malformed fields are dropped, not fatal. */
function scenariosOf(b: Obj, field: 'launch' | 'setup' | 'update'): Partial<Record<'launch' | 'setup' | 'update', Record<string, LaunchScenario>>> {
  const raw0 = b[field]
  if (!isObj(raw0)) return {}
  const out: Record<string, LaunchScenario> = {}
  for (const [key, raw] of Object.entries(raw0)) {
    if (!SCENARIO_KEY.test(key) || !isObj(raw)) continue
    const sc: LaunchScenario = {}
    if (Array.isArray(raw.requires)) {
      const req = raw.requires
        .map((r) => (typeof r === 'string' ? r : Array.isArray(r) ? r.filter((x): x is string => typeof x === 'string' && PLUGIN_ID.test(x)) : null))
        .filter((r): r is string | string[] => (typeof r === 'string' ? PLUGIN_ID.test(r) : !!r?.length))
      if (req.length) sc.requires = req
    }
    const runner = optStr(raw, 'runner')
    if (runner && PLUGIN_ID.test(runner)) sc.runner = runner
    const executable = optStr(raw, 'executable')
    if (executable) sc.executable = executable
    const args = argList(raw.args)
    if (args) sc.args = args
    if (isObj(raw.env)) {
      const env = Object.fromEntries(Object.entries(raw.env).filter(([k, v]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof v === 'string')) as Record<string, string>
      if (Object.keys(env).length) sc.env = env
    }
    const cwd = optStr(raw, 'cwd')
    if (cwd) sc.cwd = cwd
    if (isObj(raw.plugins)) {
      const plugins: NonNullable<LaunchScenario['plugins']> = {}
      for (const [name, o] of Object.entries(raw.plugins)) if (PLUGIN_ID.test(name) && isObj(o) && isObj(o.config)) plugins[name] = { config: o.config }
      if (Object.keys(plugins).length) sc.plugins = plugins
    }
    out[key] = sc
  }
  return Object.keys(out).length ? { [field]: out } : {}
}

export function hostName(url: string): string {
  try {
    const u = new URL(url)
    return u.hostname || u.pathname.split('/').filter(Boolean).slice(-2, -1)[0] || url
  } catch {
    return url
  }
}
