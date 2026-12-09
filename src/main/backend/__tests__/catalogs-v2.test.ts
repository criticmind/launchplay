import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { summarizeSecurity } from '../../../shared/security'
import type { ApiEvent } from '../../../shared/api'
import { Catalogs } from '../catalogs'
import { createDiskBackend, type DiskBackend } from '../disk'
import { Storage } from '../storage'
import type { Fetcher } from '../net'
import { parseCatalog, parseGitHubRef } from '../schema'
import { fileFetch, repoRoot, tempDir } from './helpers'

const TEST_CATALOG = join(repoRoot, 'catalog', 'test', 'catalog.json')

/** Serves raw.githubusercontent.com/criticmind/launchplay/HEAD/… from this checkout. */
const repoFetch: Fetcher = (url, init) => {
  const m = url.match(/^https:\/\/raw\.githubusercontent\.com\/criticmind\/launchplay\/HEAD\/(.*)$/)
  return fileFetch(m ? pathToFileURL(join(repoRoot, decodeURIComponent(m[1]))).href : url, init)
}

describe('catalog format v2', () => {
  it('parses GitHub folder references', () => {
    expect(parseGitHubRef('owner/repo')).toMatchObject({ repo: 'owner/repo', path: '', url: 'https://raw.githubusercontent.com/owner/repo/HEAD/' })
    expect(parseGitHubRef('github:owner/repo/games/x@v1.2')).toMatchObject({
      path: 'games/x',
      ref: 'v1.2',
      url: 'https://raw.githubusercontent.com/owner/repo/v1.2/games/x/'
    })
    expect(parseGitHubRef('https://github.com/owner/repo/tree/main/games/x')).toMatchObject({ ref: 'main', path: 'games/x' })
    expect(() => parseGitHubRef('owner')).toThrow(/GitHub/)
    expect(() => parseGitHubRef('owner/repo/../x')).toThrow(/GitHub/)
  })

  it('reads source info, every kind of entry and security claims', () => {
    const url = 'https://games.example/c/catalog.json'
    const c = parseCatalog(
      {
        schema: 'launchplay.catalog/v2',
        source: {
          name: 'NAS',
          icon: 'icon.png',
          links: [{ title: 'Discord', url: 'https://discord.gg/x', kind: 'discord' }, { url: 'file:///etc/passwd' }],
          maintainer: { name: 'Dima', email: 'd@example.com' },
          refresh: 600
        },
        games: [
          { id: 'a', manifest: 'a.json' },
          { id: 'b', game: { title: 'B', media: { poster: 'b.jpg' } } },
          { id: 'c', folder: 'https://mydomain.com/gamefolder', security: { scanner: 'VirusTotal', result: 'clean', sha256: 'AB'.repeat(32) } },
          { id: 'd', github: 'owner/repo/d', meta: 'game.yaml', security: [{ scanner: 'x', result: 'unknown' }] }
        ]
      },
      url
    )
    expect(c.info).toEqual({
      name: 'NAS',
      icon: 'https://games.example/c/icon.png',
      links: [{ title: 'Discord', url: 'https://discord.gg/x', kind: 'discord' }],
      maintainer: { name: 'Dima', email: 'd@example.com' },
      refresh: 600
    })
    expect(c.games.map((g) => g.ref.kind)).toEqual(['manifest', 'inline', 'folder', 'github'])
    expect(c.games[2].ref).toEqual({ kind: 'folder', url: 'https://mydomain.com/gamefolder/' })
    expect(c.games[2].security).toEqual([{ scanner: 'VirusTotal', result: 'clean', sha256: 'ab'.repeat(32) }])
    expect(c.games[3].ref).toMatchObject({ meta: 'game.yaml', url: 'https://raw.githubusercontent.com/owner/repo/HEAD/d/' })
    expect(c.games[3].security).toBeUndefined()
    expect(() => parseCatalog({ games: [{ id: 'x', manifest: 'a', folder: 'b' }] }, url)).toThrow(/exactly one/)
  })

  it('reads links to other catalogs', () => {
    const url = 'https://games.example/c/catalog.json'
    const c = parseCatalog(
      {
        games: [],
        catalogs: ['other.json', { url: 'https://b.example/cat.yaml', name: 'B', poster: 'b.jpg' }, 'other.json', 'catalog.json', { name: 'no url' }, 'ftp://x/y']
      },
      url
    )
    expect(c.catalogs).toEqual([
      { url: 'https://games.example/c/other.json', name: 'games.example' },
      { url: 'https://b.example/cat.yaml', name: 'B', poster: 'https://games.example/c/b.jpg' }
    ])
  })

  it('reads the documented example', async () => {
    const file = join(repoRoot, 'docs', 'examples', 'catalog.example.json')
    const c = parseCatalog(JSON.parse(await readFile(file, 'utf8')), pathToFileURL(file).href)
    expect(c.info.links).toHaveLength(3)
    expect(c.games.map((g) => g.ref.kind)).toEqual(['manifest', 'folder', 'github', 'inline'])
    expect(c.games[0].security?.[0].result).toBe('clean')
  })
})

describe('catalog index', () => {
  let tmp: Awaited<ReturnType<typeof tempDir>>
  let backends: DiskBackend[]
  const make = (fetch: Fetcher = repoFetch) => {
    const b = createDiskBackend({ dataDir: join(tmp.path, 'data'), platform: 'linux', arch: 'x64', fetch, syncAfterMs: Infinity, refreshTickMs: 0, dirs: { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: tmp.path } })
    backends.push(b)
    return b
  }

  beforeEach(async () => {
    tmp = await tempDir()
    backends = []
  })
  afterEach(async () => {
    backends.forEach((b) => b.close())
    await tmp.cleanup()
  })

  it('indexes the local test catalog and adds games of every kind', async () => {
    const api = make()
    await api.ready
    const src = await api.addCatalog(TEST_CATALOG)
    expect(src).toMatchObject({ id: 'launchplay-test', kind: 'file', status: 'ok', gameCount: 4 })
    expect(src.icon).toMatch(/^lp-media:\/\/local\/catalogs\/launchplay-test\/media\/icon-/)
    const cat = (await api.getCatalog(src.id))!
    expect(cat.info.links?.[0].kind).toBe('github')
    expect(cat.games.map((g) => g.title)).toEqual(['Starfall Drift', 'Hollow Pines', 'Neon Courier', 'Ashen Crown'])
    // Hashes of the builds are indexed for entries whose claims name a file.
    expect(summarizeSecurity(cat.games[0].security, cat.games[0].buildHashes)?.level).toBe('clean')
    expect(summarizeSecurity(cat.games[3].security, cat.games[3].buildHashes)?.level).toBe('unmatched')

    const inline = await api.addFromCatalog(src.id, 'dev.mossbyte.hollow-pines')
    expect(inline.manifest.builds.find((b) => b.platform === 'linux')?.launch?.['*']).toMatchObject({ runner: 'direct' })
    expect(inline.manifest.builds[0].security?.[0].scanner).toBe('ClamAV')

    const folder = await api.addFromCatalog(src.id, 'io.parcelpunk.neon-courier')
    expect(folder.state.manifestUrl).toMatch(/catalog\/test\/games\/neon-courier\/meta\.yaml$/)
    expect(folder.manifest.builds.find((b) => b.platform === 'linux')).toMatchObject({
      url: expect.stringMatching(/games\/neon-courier\/game\.zip$/),
      setup: { '*': { executable: 'setup.sh', args: ['{installDir}'] } }
    })
    expect(folder.manifest.security?.[0].result).toBe('warning')

    const gh = await api.addFromCatalog(src.id, 'com.emberfall.ashen-crown')
    expect(gh.state.manifestUrl).toBe('https://raw.githubusercontent.com/criticmind/launchplay/HEAD/catalog/test/games/ashen-crown/meta.toml')
    expect(gh.manifest.title).toBe('Ashen Crown')
    expect(gh.manifest.builds).toHaveLength(3)

    // Linked catalogs are indexed with cached covers, and can be previewed before connecting.
    expect(cat.catalogs?.map((c) => c.name)).toEqual(['LaunchPlay Classics', 'LaunchPlay Demo', 'LaunchPlay Demo on GitHub'])
    expect(cat.catalogs?.[0].poster).toMatch(/^lp-media:/)
    const classics = cat.catalogs![0].url
    const preview = await api.previewCatalog(classics)
    expect(preview).toMatchObject({ gameCount: 2, catalog: { name: 'LaunchPlay Classics', info: { license: 'CC0-1.0' } } })
    expect(preview.connectedId).toBeUndefined()
    expect(preview.catalog.info.banner).toMatch(/^lp-media:\/\/local\/cache\/previews\//)
    expect(preview.catalog.games.map((g) => g.title)).toEqual(['Tidecaller', 'Pixel Kitchen'])
    expect(await api.listCatalogs()).toHaveLength(1)
    const added = await api.addCatalog(classics)
    expect((await api.previewCatalog(classics)).connectedId).toBe(added.id)

    // The index survives a restart; the catalog is not fetched again.
    const again = make(() => Promise.reject(new Error('offline')))
    await again.ready
    expect((await again.listCatalogs()).map((c) => c.id)).toEqual(['launchplay-test', 'launchplay-classics'])
    expect((await again.getCatalog('launchplay-test'))?.games).toHaveLength(4)
  })

  it('re-reads a local catalog file when it changes', async () => {
    const file = join(tmp.path, 'games.yaml')
    const write = (titles: string[], at: number) =>
      writeFile(file, `source:\n  name: Local\ngames:\n${titles.map((t, i) => `  - id: g${i}\n    game: { title: ${t}, media: { poster: p.png } }\n`).join('')}`).then(() => utimes(file, at, at))
    await write(['One'], 1000)
    const catalogs = new Catalogs(new Storage(join(tmp.path, 'data')), fileFetch, { refreshMs: 60 * 60 * 1000 })
    await catalogs.load()
    const src = await catalogs.add(file)
    expect(src).toMatchObject({ id: 'games', name: 'Local', kind: 'file', gameCount: 1 })
    expect(await catalogs.due()).toEqual([])
    // An hour later a remote catalog would be due; a file is due as soon as it changes.
    expect(await catalogs.due(Date.now() + 61 * 60 * 1000)).toEqual(['games'])
    await write(['One', 'Two'], 2000)
    expect(await catalogs.due()).toEqual(['games'])
    expect((await catalogs.sync('games')).gameCount).toBe(2)
    expect(catalogs.get('games')?.games.map((g) => g.title)).toEqual(['One', 'Two'])
    expect(await catalogs.due()).toEqual([])
    catalogs.close()
  })

  it('upgrades an index made before catalog links existed', async () => {
    const { DatabaseSync } = await import('node:sqlite')
    const { CatalogIndex } = await import('../catalog-index')
    const file = join(tmp.path, 'index.db')
    const old = new DatabaseSync(file)
    old.exec(`CREATE TABLE sources (id TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, name TEXT NOT NULL, icon TEXT,
      enabled INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL, error TEXT, info TEXT, updated_at TEXT, game_count INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT, last_checked_at TEXT, next_sync_at TEXT, etag TEXT, last_modified TEXT, content_hash TEXT, file_mtime REAL, added_at TEXT NOT NULL);
      INSERT INTO sources (id, url, kind, name, status, added_at) VALUES ('a', 'https://a/c.json', 'remote', 'A', 'ok', '2026-01-01');
      PRAGMA user_version = 1;`)
    old.close()
    const index = new CatalogIndex(file)
    index.saveSource({ ...index.source('a')!, catalogs: [{ url: 'https://b/c.json', name: 'B' }] })
    expect(index.source('a')?.catalogs).toEqual([{ url: 'https://b/c.json', name: 'B' }])
    index.close()
  })

  it('moves catalogs from the old per-folder files into the index', async () => {
    const data = join(tmp.path, 'data')
    await mkdir(join(data, 'catalogs', 'old'), { recursive: true })
    await writeFile(join(data, 'catalogs', 'old', 'source.json'), JSON.stringify({ id: 'old', url: pathToFileURL(TEST_CATALOG).href, name: 'Old', enabled: true, gameCount: 1, status: 'ok', lastSyncedAt: '2026-01-01T00:00:00Z' }))
    await writeFile(join(data, 'catalogs', 'old', 'catalog.json'), JSON.stringify({ name: 'Old', description: 'Legacy', games: [{ id: 'x.y', manifest: 'https://x/m.json', title: 'XY' }] }))
    const api = make()
    await api.ready
    expect(await api.listCatalogs()).toEqual([expect.objectContaining({ id: 'old', name: 'Old', kind: 'file', status: 'ok' })])
    const cat = await api.getCatalog('old')
    expect(cat?.description).toBe('Legacy')
    expect(cat?.games[0]).toEqual({ id: 'x.y', ref: { kind: 'manifest', url: 'https://x/m.json' }, title: 'XY' })
    await expect(readFile(join(data, 'catalogs', 'old', 'source.json'))).rejects.toThrow(/ENOENT/)
  })

  it('previews a catalog game without adding it', async () => {
    const api = make()
    await api.ready
    const src = await api.addCatalog(TEST_CATALOG)
    const p = await api.previewCatalogGame(src.id, 'io.parcelpunk.neon-courier')
    expect(p.manifest.title).toBe('Neon Courier')
    expect(p.manifest.media.poster).toMatch(/^lp-media:\/\/local\/cache\/previews\/games\/io\.parcelpunk\.neon-courier\//)
    expect(p.run).toMatchObject({ ok: true, build: { platform: 'linux' } })
    expect(p.setup).toBe(true)
    expect(await api.listGames()).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('runs the setup step after unpacking, and fails the install when it fails', async () => {
    const api = createDiskBackend({ dataDir: join(tmp.path, 'data'), platform: process.platform, arch: process.arch, fetch: repoFetch, syncAfterMs: Infinity, refreshTickMs: 0, dirs: { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: tmp.path } })
    backends.push(api)
    await api.ready
    await api.updateSettings({ libraryPath: join(tmp.path, 'Games') })
    const events: ApiEvent[] = []
    api.onEvent((e) => events.push(e))
    const src = await api.addCatalog(TEST_CATALOG)
    await api.addFromCatalog(src.id, 'io.parcelpunk.neon-courier')
    await api.install('io.parcelpunk.neon-courier')
    await waitFor(() => events.some((e) => e.type === 'install-finished'))
    expect(events.find((e) => e.type === 'install-finished')).toEqual({ type: 'install-finished', id: 'io.parcelpunk.neon-courier' })
    expect(events.some((e) => e.type === 'game-updated' && e.game.state.install.kind === 'installing' && e.game.state.install.step === 'setup')).toBe(true)
    const dir = join(tmp.path, 'Games', 'io.parcelpunk.neon-courier')
    expect(await readFile(join(dir, 'setup-done.txt'), 'utf8')).toMatch(/Neon Courier set up/)

    // A setup that exits with an error fails the install and leaves the game not installed.
    const root = join(tmp.path, 'remote')
    await mkdir(root, { recursive: true })
    await writeFile(join(root, 'fail.sh'), '#!/bin/sh\nexit 3\n')
    await writeFile(join(root, 'poster.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    const platform = process.platform === 'darwin' ? 'macos' : 'linux'
    await writeFile(
      join(root, 'catalog.json'),
      JSON.stringify({
        source: { id: 'failing', name: 'Failing' },
        games: [{ id: 'test.failing', game: { title: 'Failing', media: { poster: 'poster.svg' }, builds: [{ platform, version: '1', url: 'fail.sh', install: 'file', executable: 'fail.sh', setup: { '*': { executable: 'fail.sh' } } }] } }]
      })
    )
    const failing = await api.addCatalog(join(root, 'catalog.json'))
    await api.addFromCatalog(failing.id, 'test.failing')
    events.length = 0
    await api.install('test.failing')
    await waitFor(() => events.some((e) => e.type === 'install-finished'))
    expect(events.find((e) => e.type === 'install-finished')).toMatchObject({ id: 'test.failing', error: expect.stringMatching(/exited with code 3/) })
    expect((await api.getGame('test.failing'))?.state.install.kind).toBe('not-installed')
  })

  it('reads games again whose metadata could not be read', async () => {
    const root = join(tmp.path, 'remote')
    await mkdir(join(root, 'game'), { recursive: true })
    await writeFile(join(root, 'catalog.yaml'), 'source: { name: Later }\ngames:\n  - { id: x.later, folder: game }\n')
    const catalogs = new Catalogs(new Storage(join(tmp.path, 'data')), fileFetch)
    await catalogs.load()
    const src = await catalogs.add(join(root, 'catalog.yaml'))
    expect(catalogs.get(src.id)?.games[0]).toMatchObject({ title: 'x.later', unresolved: expect.stringMatching(/No meta\.json/) })
    await writeFile(join(root, 'game', 'meta.yaml'), 'title: Later Game\nmedia: { poster: p.png }\n')
    // A background refresh: the catalog file did not change, but the game is read again.
    await catalogs.sync(src.id)
    const [entry] = catalogs.get(src.id)!.games
    expect(entry.title).toBe('Later Game')
    expect(entry.unresolved).toBeUndefined()
    catalogs.close()
  })
})

async function waitFor(check: () => boolean, ms = 10_000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('Timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}
