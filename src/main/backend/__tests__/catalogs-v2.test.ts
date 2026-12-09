import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { summarizeSecurity } from '../../../shared/security'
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
    expect(folder.manifest.builds.find((b) => b.platform === 'linux')?.url).toMatch(/games\/neon-courier\/demo-game\.sh$/)
    expect(folder.manifest.security?.[0].result).toBe('warning')

    const gh = await api.addFromCatalog(src.id, 'com.emberfall.ashen-crown')
    expect(gh.state.manifestUrl).toBe('https://raw.githubusercontent.com/criticmind/launchplay/HEAD/catalog/test/games/ashen-crown/meta.toml')
    expect(gh.manifest.title).toBe('Ashen Crown')
    expect(gh.manifest.builds).toHaveLength(3)

    // The index survives a restart; the catalog is not fetched again.
    const again = make(() => Promise.reject(new Error('offline')))
    await again.ready
    expect(await again.listCatalogs()).toEqual([expect.objectContaining({ id: 'launchplay-test', status: 'ok' })])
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
})
