import { splitCommand } from '../../shared/command'
import type { Catalog, CatalogEntry, GameBuild, GameManifest, LaunchScenario, Platform, SaveLocation } from '../../shared/types'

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

export function parseCatalog(data: unknown, url: string): Catalog {
  if (!isObj(data)) throw new SchemaError('Catalog: expected a JSON object')
  if (data.schema !== undefined && data.schema !== 'launchplay.catalog/v1')
    throw new SchemaError(`Catalog: unsupported schema ${JSON.stringify(data.schema)}`)
  if (!Array.isArray(data.games)) throw new SchemaError('Catalog: "games" must be an array')
  const seen = new Set<string>()
  const games: CatalogEntry[] = []
  for (const [i, g] of data.games.entries()) {
    if (!isObj(g)) throw new SchemaError(`Catalog: games[${i}] must be an object`)
    const id = str(g, 'id', `Catalog games[${i}]`)
    if (seen.has(id)) continue
    seen.add(id)
    games.push({
      id,
      manifest: resolveUrl(str(g, 'manifest', `Catalog games[${i}]`), url),
      title: optStr(g, 'title'),
      poster: optUrl(optStr(g, 'poster'), url),
      genres: Array.isArray(g.genres) ? strList(g, 'genres') : undefined
    })
  }
  return {
    schema: 'launchplay.catalog/v1',
    id: optStr(data, 'id') ?? '',
    name: optStr(data, 'name') ?? hostName(url),
    description: optStr(data, 'description'),
    maintainer: optStr(data, 'maintainer'),
    homepage: optUrl(optStr(data, 'homepage'), url),
    updatedAt: optStr(data, 'updatedAt') ?? new Date().toISOString(),
    games
  }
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
      ...launchOf(b),
      arch: (['x64', 'arm64', 'universal'] as const).find((a) => a === b.arch),
      version: optStr(b, 'version') ?? '1.0',
      url: resolveUrl(bUrl, url),
      sizeBytes: typeof b.sizeBytes === 'number' && b.sizeBytes >= 0 ? b.sizeBytes : 0,
      sha256: optStr(b, 'sha256'),
      executable,
      args: argList(b.args)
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
    developer: optStr(data, 'developer') ?? '',
    publisher: optStr(data, 'publisher'),
    releaseDate: optStr(data, 'releaseDate'),
    genres: strList(data, 'genres'),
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
    saves: saves.length ? saves : undefined
  }
}

const SCENARIO_KEY = /^(\*|(macos|windows|linux)(-(x64|arm64))?)$/

/** Arguments as a list, or a command-line string split like a shell does. */
function argList(v: unknown): string[] | undefined {
  if (typeof v === 'string') return splitCommand(v)
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined
}

/** build.launch: scenarios by host. Unknown keys and malformed fields are dropped, not fatal. */
function launchOf(b: Obj): { launch?: Record<string, LaunchScenario> } {
  if (!isObj(b.launch)) return {}
  const out: Record<string, LaunchScenario> = {}
  for (const [key, raw] of Object.entries(b.launch)) {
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
  return Object.keys(out).length ? { launch: out } : {}
}

export function hostName(url: string): string {
  try {
    const u = new URL(url)
    return u.hostname || u.pathname.split('/').filter(Boolean).slice(-2, -1)[0] || url
  } catch {
    return url
  }
}
