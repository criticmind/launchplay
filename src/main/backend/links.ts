import type { CatalogEntry, GameLink, GameRef } from '../../shared/types'
import { normalizeUrl } from './catalogs'
import { fetchDocument, fetchFirst, NotFoundError } from './documents'
import type { Fetcher } from './net'
import { META_FILES, parseCatalog, parseGitHubRef } from './schema'

/**
 * Adding by link (docs/catalogs.md#adding-by-link). A link can point to:
 * - a game manifest file (JSON, YAML or TOML);
 * - a catalog file;
 * - a folder (HTTP, local or a GitHub repository folder) holding meta.{json,yaml,yml,toml}
 *   for a game, or catalog.{json,yaml,yml,toml} for a catalog.
 * A file is told apart by its content: a document with a `games` list (or a catalog schema)
 * is a catalog, anything else is read as a game manifest.
 */

/** Names tried, in order, in a folder that holds no game metadata. */
export const CATALOG_FILES = ['catalog.json', 'catalog.yaml', 'catalog.yml', 'catalog.toml']

const DOC_EXT = /\.(json|ya?ml|toml)$/i

export type LinkKind =
  /** `url`: the catalog document itself. */
  | { kind: 'catalog'; url: string }
  /** `link`: what is stored on the game to read it again; `entry`: id and where its metadata is. */
  | { kind: 'game'; link: GameLink; entry: CatalogEntry }

/** Tells what a link points to. Rejects when it is neither a game nor a catalog. */
export async function detectLink(fetcher: Fetcher, input: string): Promise<LinkKind> {
  const s = input.trim()
  if (!s) throw new Error('Paste a link to a game or a catalog')

  // A file in a GitHub repository: read it from raw.githubusercontent.com.
  const blob = s.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+?)\/?(?:[?#].*)?$/)
  if (blob && DOC_EXT.test(blob[3])) return detectFile(fetcher, `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`, s)

  if (isGitHubFolder(s)) {
    const gh = parseGitHubRef(s)
    const link = s.replace(/\/+$/, '')
    return detectFolder(fetcher, gh.url, link, gh)
  }

  const url = normalizeUrl(s)
  if (DOC_EXT.test(new URL(url).pathname)) return detectFile(fetcher, url, url)
  return detectFolder(fetcher, url.endsWith('/') ? url : `${url}/`, url, undefined, url.endsWith('/') ? undefined : url)
}

/**
 * The game a stored link names: a game in a catalog (link.gameId) or the game the link itself
 * points to. Used to read a linked game again.
 */
export async function linkEntry(fetcher: Fetcher, link: GameLink): Promise<CatalogEntry> {
  if (link.gameId) {
    const url = normalizeUrl(link.url)
    const doc = (await fetchDocument(fetcher, url))!
    const entry = parseCatalog(doc.data, url).games.find((g) => g.id === link.gameId)
    if (!entry) throw new Error(`Game ${link.gameId} is no longer in ${url}`)
    return entry
  }
  const found = await detectLink(fetcher, link.url)
  if (found.kind !== 'game') throw new Error(`${link.url} is a catalog now, not a game`)
  return found.entry
}

/** `owner/repo[/path][@ref]`, `github:…` or a github.com repository/tree link. */
export function isGitHubFolder(s: string): boolean {
  if (/^github:/i.test(s)) return true
  if (/^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+(\/tree\/.*)?\/?$/i.test(s)) return true
  // A bare owner/repo: the first part has no dot, so example.com/games is still a web address.
  return /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*(@[\w./-]+)?$/.test(s) && !DOC_EXT.test(s.split('@')[0])
}

async function detectFile(fetcher: Fetcher, url: string, link: string): Promise<LinkKind> {
  const doc = (await fetchDocument(fetcher, url))!
  return classify(doc.data, url, link)
}

function classify(data: unknown, url: string, link: string): LinkKind {
  if (isCatalog(data)) return { kind: 'catalog', url }
  const id = idOf(data) ?? idFromUrl(url)
  return { kind: 'game', link: { url: link }, entry: { id, ref: { kind: 'manifest', url } } }
}

async function detectFolder(
  fetcher: Fetcher,
  folder: string,
  link: string,
  gh?: Extract<GameRef, { kind: 'github' }>,
  /** The link as typed, when it may also be a document without an extension (an API endpoint). */
  bare?: string
): Promise<LinkKind> {
  try {
    const meta = await fetchFirst(fetcher, folder, META_FILES)
    const ref: GameRef = gh ?? { kind: 'folder', url: folder }
    const id = idOf(meta.data) ?? (gh ? idFromGitHub(gh) : idFromUrl(folder))
    return { kind: 'game', link: { url: link }, entry: { id, ref } }
  } catch (e) {
    if (!(e instanceof NotFoundError)) throw e
  }
  try {
    const cat = await fetchFirst(fetcher, folder, CATALOG_FILES)
    return { kind: 'catalog', url: cat.url }
  } catch (e) {
    if (!(e instanceof NotFoundError)) throw e
  }
  if (bare) {
    try {
      return await detectFile(fetcher, bare, link)
    } catch {
      // Not a document either: report what was looked for.
    }
  }
  throw new Error(`Found neither a game (meta.json, meta.yaml, meta.toml) nor a catalog (catalog.json, catalog.yaml, catalog.toml) at ${link}`)
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function isCatalog(data: unknown): boolean {
  return isObj(data) && (Array.isArray(data.games) || (typeof data.schema === 'string' && data.schema.startsWith('launchplay.catalog/')))
}

function idOf(data: unknown): string | undefined {
  return isObj(data) && typeof data.id === 'string' && data.id.trim() ? data.id.trim() : undefined
}

const slug = (parts: string[]) =>
  parts
    .map((p) => p.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''))
    .filter(Boolean)
    .join('.')

/** A stable id for a game whose manifest does not name one: taken from where it lives. */
export function idFromGitHub(gh: Extract<GameRef, { kind: 'github' }>): string {
  return slug(['github', ...gh.repo.split('/'), ...gh.path.split('/')])
}

export function idFromUrl(url: string): string {
  const u = new URL(url)
  const parts = decodeURIComponent(u.pathname).split('/').filter(Boolean)
  const last = parts.length - 1
  if (last >= 0 && DOC_EXT.test(parts[last])) {
    parts[last] = parts[last].replace(DOC_EXT, '')
    // meta.json / manifest.json say nothing about the game: the folder does.
    if (/^(meta|manifest|game)$/i.test(parts[last]) && last > 0) parts.pop()
  }
  const host = u.protocol === 'file:' ? 'local' : u.hostname.replace(/^www\./, '')
  return slug([host, ...parts.slice(-3)]) || 'game'
}
