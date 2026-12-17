import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDiskBackend, type DiskBackend } from '../disk'
import { detectLink, idFromUrl, isGitHubFolder } from '../links'
import type { Fetcher } from '../net'
import { fileFetch, repoRoot, tempDir } from './helpers'

/** Serves raw.githubusercontent.com/criticmind/launchplay/<ref>/… from this checkout. */
const repoFetch: Fetcher = (url, init) => {
  const m = url.match(/^https:\/\/raw\.githubusercontent\.com\/criticmind\/launchplay\/[^/]+\/(.*)$/)
  return fileFetch(m ? pathToFileURL(join(repoRoot, decodeURIComponent(m[1]))).href : url, init)
}

const TEST_CATALOG_DIR = join(repoRoot, 'catalog', 'test')
const POSTER = pathToFileURL(join(repoRoot, 'catalog', 'demo', 'games', 'neon-courier', 'poster.jpg')).href

describe('add by link', () => {
  let tmp: { path: string; cleanup(): Promise<void> }
  let backends: DiskBackend[]

  beforeEach(async () => {
    tmp = await tempDir()
    backends = []
  })
  afterEach(async () => {
    backends.forEach((b) => b.close())
    await tmp.cleanup()
  })

  const backend = async () => {
    const b = createDiskBackend({ dataDir: join(tmp.path, 'data'), platform: 'linux', arch: 'x64', fetch: repoFetch, syncAfterMs: Infinity, refreshTickMs: 0, dirs: { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: tmp.path } })
    backends.push(b)
    await b.ready
    return b
  }

  const write = async (rel: string, data: unknown) => {
    const p = join(tmp.path, rel)
    await mkdir(join(p, '..'), { recursive: true })
    await writeFile(p, typeof data === 'string' ? data : JSON.stringify(data))
    return p
  }

  it('tells GitHub references from web addresses', () => {
    expect(isGitHubFolder('owner/repo')).toBe(true)
    expect(isGitHubFolder('owner/repo/games/x@main')).toBe(true)
    expect(isGitHubFolder('github:owner/repo')).toBe(true)
    expect(isGitHubFolder('https://github.com/owner/repo')).toBe(true)
    expect(isGitHubFolder('https://github.com/owner/repo/tree/main/games')).toBe(true)
    expect(isGitHubFolder('example.com/games')).toBe(false)
    expect(isGitHubFolder('https://example.com/owner/repo')).toBe(false)
    expect(isGitHubFolder('https://github.com/owner/repo/blob/main/catalog.json')).toBe(false)
  })

  it('makes an id from where a game lives when its manifest has none', () => {
    expect(idFromUrl('https://games.example/starfall/meta.json')).toBe('games-example.starfall')
    expect(idFromUrl('https://www.games.example/files/Hollow%20Pines.yaml')).toBe('games-example.files.hollow-pines')
  })

  it('finds a game folder, a manifest file, a catalog folder and a catalog file', async () => {
    await write('game/meta.json', { title: 'Folder Game', media: { poster: POSTER } })
    await write('manifest.yaml', `id: x.file-game\ntitle: File Game\nmedia:\n  poster: ${POSTER}\n`)
    await write('shelf/catalog.json', { games: [] })

    const folder = await detectLink(fileFetch, join(tmp.path, 'game'))
    expect(folder).toMatchObject({ kind: 'game', entry: { id: expect.stringMatching(/^local\..*\.game$/), ref: { kind: 'folder', url: pathToFileURL(join(tmp.path, 'game')).href + '/' } } })

    const file = await detectLink(fileFetch, join(tmp.path, 'manifest.yaml'))
    expect(file).toMatchObject({ kind: 'game', entry: { id: 'x.file-game', ref: { kind: 'manifest' } } })

    expect(await detectLink(fileFetch, join(tmp.path, 'shelf'))).toEqual({ kind: 'catalog', url: pathToFileURL(join(tmp.path, 'shelf', 'catalog.json')).href })
    expect(await detectLink(fileFetch, join(tmp.path, 'shelf', 'catalog.json'))).toMatchObject({ kind: 'catalog' })

    await mkdir(join(tmp.path, 'empty'))
    await expect(detectLink(fileFetch, join(tmp.path, 'empty'))).rejects.toThrow(/neither a game .* nor a catalog/)
  })

  it('reads GitHub repository folders and file links', async () => {
    const gh = await detectLink(repoFetch, 'criticmind/launchplay/catalog/test/games/ashen-crown')
    expect(gh).toMatchObject({ kind: 'game', link: { url: 'criticmind/launchplay/catalog/test/games/ashen-crown' }, entry: { id: 'github.criticmind.launchplay.catalog.test.games.ashen-crown', ref: { kind: 'github' } } })

    const cat = await detectLink(repoFetch, 'https://github.com/criticmind/launchplay/tree/main/catalog/test')
    expect(cat).toEqual({ kind: 'catalog', url: 'https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/test/catalog.json' })

    const blob = await detectLink(repoFetch, 'https://github.com/criticmind/launchplay/blob/main/catalog/test/games/neon-courier/meta.yaml')
    expect(blob).toMatchObject({ kind: 'game', entry: { id: 'io.parcelpunk.neon-courier', ref: { kind: 'manifest', url: 'https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/test/games/neon-courier/meta.yaml' } } })
  })

  it('previews and adds a game by link, and keeps the link to refresh it', async () => {
    const api = await backend()
    const target = await api.inspectLink('criticmind/launchplay/catalog/test/games/ashen-crown')
    if (target.kind !== 'game') throw new Error('expected a game')
    expect(target.preview.manifest.title).toBe('Ashen Crown')
    expect(await api.listGames()).toEqual([])

    const g = await api.addFromLink(target.link)
    expect(g.state).toMatchObject({ catalogId: null, link: { url: 'criticmind/launchplay/catalog/test/games/ashen-crown' } })
    expect(g.state.manifestUrl).toMatch(/ashen-crown\/meta\.toml$/)
    expect((await api.listGames()).map((x) => x.manifest.id)).toEqual(['github.criticmind.launchplay.catalog.test.games.ashen-crown'])
    // Adding the same link again keeps the one game.
    await api.addFromLink(target.link)
    expect(await api.listGames()).toHaveLength(1)
  })

  it('opens a catalog by link, adds one of its games without connecting it, or connects it', async () => {
    const api = await backend()
    const target = await api.inspectLink(TEST_CATALOG_DIR)
    if (target.kind !== 'catalog') throw new Error('expected a catalog')
    expect(target.preview.catalog.games.map((g) => g.id)).toContain('dev.mossbyte.hollow-pines')

    const link = { url: target.preview.url, gameId: 'dev.mossbyte.hollow-pines' }
    expect((await api.previewLinkGame(link)).manifest.title).toBe('Hollow Pines')
    const g = await api.addFromLink(link)
    expect(g.state).toMatchObject({ catalogId: null, link })
    expect(await api.listCatalogs()).toEqual([])

    // Connecting takes a folder too: its catalog.json is found.
    const src = await api.addCatalog(TEST_CATALOG_DIR)
    expect(src.url).toBe(pathToFileURL(join(TEST_CATALOG_DIR, 'catalog.json')).href)
    // A game link is not a catalog.
    await expect(api.addCatalog(join(TEST_CATALOG_DIR, 'games', 'neon-courier'))).rejects.toThrow(/is a game, not a catalog/)
  })
})
