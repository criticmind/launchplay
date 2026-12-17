import type { GameManifest, GameMedia, ISODate, Url } from './types'
import { normalizeGenres } from './genres'

/**
 * Game metadata lookup: titles, descriptions, posters, screenshots, videos and genres from
 * sources the user configures. A source is a URL template with `{{query}}` / `{{game_name}}`
 * placeholders; a GET on the expanded URL returns a standardized JSON document
 * (`launchplay.metadata/v1`). See docs/metadata.md.
 */

export const METADATA_SCHEMA = 'launchplay.metadata/v1'

/** One game as a source describes it. Every field but `title` is optional. */
export interface MetadataResult {
  /** The source's own id of the game; used to find the same result again when refreshing. */
  id?: string
  title: string
  tagline?: string
  description?: string
  developer?: string
  publisher?: string
  releaseDate?: ISODate
  genres?: string[]
  tags?: string[]
  ageRating?: string
  players?: { min: number; max: number; online?: boolean }
  website?: Url
  /** Platforms the game was released for (informational). */
  platforms?: string[]
  media?: Partial<GameMedia>
  /** The game's page on the source's website. */
  url?: Url
  /** A URL returning this one result in the same format; used to refresh it later. */
  ref?: Url
  /** How well the result matches the query, 0–1. Results are shown best first. */
  score?: number
}

/** What a source returns. */
export interface MetadataResponse {
  schema: typeof METADATA_SCHEMA
  provider?: { name: string; homepage?: Url }
  results: MetadataResult[]
}

/** A result together with the source it came from, as the UI gets it. */
export interface MetadataCandidate extends MetadataResult {
  source: {
    /** The source's URL template, as configured. */
    template: string
    /** provider.name from the response, or the host of the URL. */
    name: string
    /** The expanded URL the result was fetched from. */
    requestUrl: string
  }
}

export interface MetadataQuery {
  /** What the user typed; defaults to the game name. */
  query: string
  /** The game's current title, for `{{game_name}}`. */
  gameName?: string
  gameId?: string
  /** Only these source templates (default: all configured ones). */
  sources?: string[]
}

export interface MetadataSearchResult {
  results: MetadataCandidate[]
  /** One entry per source asked, so the UI can say which ones failed. */
  sources: { template: string; name: string; count: number; error?: string }[]
}

/** Parts of a game's metadata that can be taken from a result. */
export type MetadataField = 'info' | 'genres' | 'images' | 'videos'
export const METADATA_FIELDS: MetadataField[] = ['info', 'genres', 'images', 'videos']

/** Where a game's metadata came from (GameState.metadata), so it can be refreshed. */
export interface MetadataLink {
  pluginId: string
  template: string
  sourceName: string
  /** The query that found it. */
  query: string
  resultId?: string
  ref?: Url
  url?: Url
  title: string
  fields: MetadataField[]
  fetchedAt: ISODate
}

/* ───────────── URL templates ───────────── */

export interface TemplateVars {
  query: string
  gameName?: string
  gameId?: string
}

/** Lowercase words joined by hyphens: "Hollow Pines!" → "hollow-pines". For static file servers. */
export function metadataSlug(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Expands a source template. Placeholders (spaces inside braces allowed):
 * `{{query}}` the search text, `{{game_name}}` the game title (the query when unknown),
 * `{{slug}}` the query as a slug, `{{game_id}}` the library id. Values are URL-encoded.
 */
export function expandTemplate(template: string, vars: TemplateVars): string {
  const values: Record<string, string> = {
    query: vars.query,
    game_name: vars.gameName || vars.query,
    slug: metadataSlug(vars.query),
    game_id: vars.gameId ?? ''
  }
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, name: string) => (name in values ? encodeURIComponent(values[name]) : all))
}

/** Source templates from the plugin's `sources` option: one per line, `#` comments and blanks skipped. */
export function parseSources(lines: unknown): string[] {
  if (!Array.isArray(lines)) return []
  return [...new Set(lines.map((l) => String(l).trim()).filter((l) => l && !l.startsWith('#')))]
}

/** Display name of a source before it answered: the host, or the file name of a file: URL. */
export function sourceLabel(template: string): string {
  try {
    const u = new URL(template.replace(/\{\{\s*\w+\s*\}\}/g, 'x'))
    return u.protocol === 'file:' ? decodeURIComponent(u.pathname.split('/').filter(Boolean).slice(-2, -1)[0] ?? 'file') : u.host
  } catch {
    return template
  }
}

/* ───────────── Parsing responses ───────────── */

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const strList = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined
  const out = [...new Set(v.map(str).filter((x): x is string => Boolean(x)))]
  return out.length ? out : undefined
}

/** Resolves a link against the response URL; keeps only http(s), file: and data: images. */
function link(v: unknown, base: string): string | undefined {
  const s = str(v)
  if (!s) return undefined
  try {
    const u = new URL(s, base)
    return ['http:', 'https:', 'file:', 'data:'].includes(u.protocol) ? u.href : undefined
  } catch {
    return undefined
  }
}

function parseResult(raw: unknown, base: string): MetadataResult | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const title = str(r.title) ?? str(r.name)
  if (!title) return null
  const m = (r.media && typeof r.media === 'object' ? r.media : {}) as Record<string, unknown>
  const screenshots = Array.isArray(m.screenshots) ? m.screenshots.map((s) => link(s, base)).filter((s): s is string => Boolean(s)) : []
  const videos = Array.isArray(m.videos)
    ? m.videos.flatMap((v) => {
        const o = (typeof v === 'string' ? { url: v } : v) as Record<string, unknown> | null
        const url = o && link(o.url, base)
        return url ? [{ title: str(o.title) ?? title, url, ...(link(o.thumbnail, base) ? { thumbnail: link(o.thumbnail, base)! } : {}) }] : []
      })
    : []
  const media: Partial<GameMedia> = {}
  for (const k of ['poster', 'hero', 'logo'] as const) {
    const u = link(m[k], base)
    if (u) media[k] = u
  }
  if (screenshots.length) media.screenshots = screenshots
  if (videos.length) media.videos = videos
  const accent = str(m.accentColor)
  if (accent && /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([^)]*\))$/i.test(accent)) media.accentColor = accent

  const p = r.players as Record<string, unknown> | undefined
  const players =
    p && typeof p === 'object' && typeof p.max === 'number' && p.max >= 1
      ? { min: typeof p.min === 'number' && p.min >= 1 ? p.min : 1, max: p.max, ...(typeof p.online === 'boolean' ? { online: p.online } : {}) }
      : undefined
  const score = typeof r.score === 'number' && Number.isFinite(r.score) ? Math.min(1, Math.max(0, r.score)) : undefined
  const release = str(r.releaseDate)
  // "categories" is accepted as another name for genres.
  const genres = strList([...((Array.isArray(r.genres) ? r.genres : []) as unknown[]), ...((Array.isArray(r.categories) ? r.categories : []) as unknown[])])

  const out: MetadataResult = { title }
  const id = typeof r.id === 'number' ? String(r.id) : str(r.id)
  if (id) out.id = id
  for (const k of ['tagline', 'description', 'developer', 'publisher', 'ageRating'] as const) {
    const v = str(r[k])
    if (v) out[k] = v
  }
  if (release && /^\d{4}(-\d{2}(-\d{2})?)?/.test(release)) out.releaseDate = release
  if (genres) out.genres = normalizeGenres(genres)
  const tags = strList(r.tags)
  if (tags) out.tags = tags
  const platforms = strList(r.platforms)
  if (platforms) out.platforms = platforms
  if (players) out.players = players
  for (const k of ['website', 'url', 'ref'] as const) {
    const u = link(r[k], base)
    if (u) out[k] = u
  }
  if (Object.keys(media).length) out.media = media
  if (score !== undefined) out.score = score
  return out
}

/**
 * Reads a source's response. Accepts the full document, a bare array of results, or a single
 * result object (handy for static files: one JSON per game). Invalid entries are skipped;
 * relative links are resolved against the response URL.
 */
export function parseMetadataResponse(raw: unknown, url: string): { provider?: MetadataResponse['provider']; results: MetadataResult[] } {
  if (Array.isArray(raw)) return { results: raw.map((r) => parseResult(r, url)).filter((r): r is MetadataResult => Boolean(r)) }
  if (!raw || typeof raw !== 'object') throw new Error(`Not a metadata document: ${url}`)
  const doc = raw as Record<string, unknown>
  if (typeof doc.schema === 'string' && doc.schema !== METADATA_SCHEMA) throw new Error(`Unsupported schema "${doc.schema}" — ${url}`)
  const pr = doc.provider as Record<string, unknown> | undefined
  const provider = pr && typeof pr === 'object' && str(pr.name) ? { name: str(pr.name)!, ...(link(pr.homepage, url) ? { homepage: link(pr.homepage, url) } : {}) } : undefined
  if (Array.isArray(doc.results)) return { provider, results: doc.results.map((r) => parseResult(r, url)).filter((r): r is MetadataResult => Boolean(r)) }
  if (doc.result) {
    const one = parseResult(doc.result, url)
    return { provider, results: one ? [one] : [] }
  }
  const one = parseResult(doc, url)
  if (!one) throw new Error(`Not a metadata document: ${url}`)
  return { provider, results: [one] }
}

/* ───────────── Applying a result ───────────── */

/**
 * The manifest with the chosen parts of a result put in. Fields the result does not have keep
 * their current values, so a sparse source never wipes what the game already had.
 */
export function applyMetadata(manifest: GameManifest, r: MetadataResult, fields: MetadataField[]): GameManifest {
  const m: GameManifest = structuredClone(manifest)
  if (fields.includes('info')) {
    m.title = r.title
    for (const k of ['tagline', 'publisher', 'releaseDate', 'ageRating', 'website'] as const) if (r[k]) m[k] = r[k]
    if (r.description) m.description = r.description
    if (r.developer) m.developer = r.developer
    if (r.players) m.players = r.players
    // The chosen title and description replace the game's translations too, or they would still be shown.
    delete m.locales
    delete m.descriptionFile
  }
  if (fields.includes('genres')) {
    if (r.genres?.length) m.genres = r.genres
    if (r.tags?.length) m.tags = r.tags
  }
  const rm = r.media ?? {}
  if (fields.includes('images')) {
    for (const k of ['poster', 'hero', 'logo', 'accentColor'] as const) if (rm[k]) m.media[k] = rm[k]
    // Only a poster: use it for the backdrop too rather than keep a generated one.
    if (rm.poster && !rm.hero) m.media.hero = rm.screenshots?.[0] ?? rm.poster
    if (rm.screenshots?.length) m.media.screenshots = rm.screenshots
  }
  if (fields.includes('videos') && rm.videos?.length) m.media.videos = rm.videos
  return m
}

/** Which parts of a game a result can fill (for the checkboxes in the UI). */
export function availableFields(r: MetadataResult): MetadataField[] {
  const m = r.media ?? {}
  return METADATA_FIELDS.filter((f) =>
    f === 'info'
      ? true
      : f === 'genres'
        ? Boolean(r.genres?.length || r.tags?.length)
        : f === 'images'
          ? Boolean(m.poster || m.hero || m.logo || m.screenshots?.length)
          : Boolean(m.videos?.length)
  )
}

/** Orders candidates: by score when given, otherwise keeps each source's order, sources interleaved. */
export function rankCandidates(lists: MetadataCandidate[][], query: string): MetadataCandidate[] {
  const q = metadataSlug(query)
  const exact = (c: MetadataCandidate) => (metadataSlug(c.title) === q ? 1 : 0)
  const flat: { c: MetadataCandidate; rank: number }[] = []
  lists.forEach((list) => list.forEach((c, i) => flat.push({ c, rank: i })))
  return flat
    .sort((a, b) => exact(b.c) - exact(a.c) || (b.c.score ?? 0.5) - (a.c.score ?? 0.5) || a.rank - b.rank)
    .map((x) => x.c)
}
