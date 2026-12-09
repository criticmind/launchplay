import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { METADATA_PLUGIN_ID } from '../../../shared/builtin-plugins'
import { createDiskBackend, type DiskBackend } from '../../backend/disk'
import { mediaPath } from '../../backend/media'
import { Storage } from '../../backend/storage'
import { fileFetch, repoRoot, tempDir } from '../../backend/__tests__/helpers'

/** The metadata plugin end to end, with the static demo source in catalog/metadata ({{slug}}.json). */
describe('game details lookup on the disk backend', () => {
  let tmp: Awaited<ReturnType<typeof tempDir>>
  let api: DiskBackend
  const make = () =>
    createDiskBackend({
      dataDir: join(tmp.path, 'data'),
      platform: process.platform,
      arch: process.arch,
      fetch: fileFetch,
      dirs: { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: join(tmp.path, 'docs') },
      syncAfterMs: Infinity
    })
  const demoSource = `${pathToFileURL(join(repoRoot, 'catalog', 'metadata')).href}/{{slug}}.json`
  const storage = () => new Storage(join(tmp.path, 'data'))

  beforeEach(async () => {
    tmp = await tempDir()
    api = make()
    await api.ready
    await api.updateSettings({ libraryPath: join(tmp.path, 'Games') })
  })
  afterEach(() => tmp.cleanup())

  /** A folder game on disk, imported with or without a picked result. */
  async function importFolder(title: string, metadata?: Parameters<DiskBackend['importGame']>[0]['metadata']) {
    const dir = join(tmp.path, 'Downloads', title)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'game.sh'), '#!/bin/sh\n')
    return api.importGame({
      path: dir,
      kind: 'folder',
      title: metadata?.candidate.title ?? title,
      developer: metadata?.candidate.developer ?? '',
      genres: metadata?.candidate.genres ?? [],
      version: '1.0',
      executable: 'game.sh',
      mode: 'in-place',
      restoreSaves: false,
      favorite: false,
      metadata
    })
  }

  it('needs a source before it is ready', async () => {
    const p = (await api.listPlugins()).find((x) => x.id === METADATA_PLUGIN_ID)
    expect(p).toMatchObject({ provides: ['metadata'], enabled: true, status: { state: 'unavailable' } })
    await expect(api.searchMetadata({ query: 'Hollow Pines' })).rejects.toThrow(/No metadata sources/)
    // A metadata plugin never runs games.
    expect((await api.getSettings()).plugins[METADATA_PLUGIN_ID].config).toMatchObject({ sources: [], searchOnImport: true, maxResults: 10 })
  })

  it('searches the sources, imports a game with the picked result and refreshes it', async () => {
    const missing = `${pathToFileURL(join(tmp.path, 'nowhere')).href}/{{slug}}.json`
    const broken = join(tmp.path, 'broken')
    await mkdir(broken)
    await writeFile(join(broken, 'hollow-pines.json'), 'not json')
    await api.updatePluginConfig(METADATA_PLUGIN_ID, { sources: [demoSource, missing, `${pathToFileURL(broken).href}/{{slug}}.json`] })
    expect((await api.listPlugins()).find((x) => x.id === METADATA_PLUGIN_ID)?.status).toEqual({ state: 'ready' })

    const found = await api.searchMetadata({ query: 'Hollow pines' })
    expect(found.results).toHaveLength(1)
    const [hit] = found.results
    expect(hit).toMatchObject({ id: 'dev.mossbyte.hollow-pines', title: 'Hollow Pines', developer: 'Mossbyte', source: { name: 'LaunchPlay demo metadata', template: demoSource } })
    // A 404 from a static source is "nothing found"; a bad answer is reported per source.
    expect(found.sources.map((s) => [s.count, s.error])).toEqual([
      [1, undefined],
      [0, undefined],
      [0, 'The answer is not JSON']
    ])

    const g = await importFolder('hollow_pines', { candidate: hit, fields: ['info', 'genres', 'images'], query: 'Hollow pines' })
    expect(g.manifest).toMatchObject({ title: 'Hollow Pines', developer: 'Mossbyte', genres: ['Horror', 'Adventure'], tags: ['Atmospheric', 'Story rich'] })
    expect(g.manifest.description).toMatch(/forest station/)
    // Images are downloaded into the game's folder.
    const poster = mediaPath(storage(), g.manifest.media.poster)
    expect((await readFile(poster!)).length).toBeGreaterThan(1000)
    expect(g.manifest.media.screenshots).toHaveLength(3)
    expect(g.manifest.media.screenshots.every((s) => s.startsWith('lp-media:'))).toBe(true)
    expect(g.state.metadata).toMatchObject({ pluginId: METADATA_PLUGIN_ID, template: demoSource, resultId: 'dev.mossbyte.hollow-pines', query: 'Hollow pines', fields: ['info', 'genres', 'images'] })

    // Survives a restart, and the source link refreshes the same result.
    const again = make()
    await again.ready
    const loaded = await again.getGame(g.manifest.id)
    expect(loaded?.state.metadata?.sourceName).toBe('LaunchPlay demo metadata')
    const fresh = await again.refreshMetadata(g.manifest.id)
    expect(fresh).toMatchObject({ id: 'dev.mossbyte.hollow-pines', title: 'Hollow Pines' })

    const unlinked = await again.unlinkMetadata(g.manifest.id)
    expect(unlinked.state.metadata).toBeUndefined()
    await expect(again.refreshMetadata(g.manifest.id)).rejects.toThrow(/no linked details source/)
  })

  it('keeps what the user typed in the import dialog over the result', async () => {
    await api.updatePluginConfig(METADATA_PLUGIN_ID, { sources: [demoSource] })
    const [hit] = (await api.searchMetadata({ query: 'tidecaller' })).results
    const dir = join(tmp.path, 'Downloads', 'tc')
    await mkdir(dir, { recursive: true })
    const g = await api.importGame({
      path: dir,
      kind: 'folder',
      title: 'Tidecaller (my copy)',
      developer: 'Someone',
      genres: [],
      version: '1.0',
      executable: '',
      mode: 'in-place',
      restoreSaves: false,
      favorite: false,
      metadata: { candidate: hit, fields: ['info', 'genres', 'images'], query: 'tidecaller' }
    })
    expect(g.manifest).toMatchObject({ title: 'Tidecaller (my copy)', developer: 'Someone', genres: hit.genres })
    expect(g.manifest.description).toBe(hit.description)
  })

  it('applies details to a catalog game and keeps them when the catalog refreshes it', async () => {
    const remote = join(tmp.path, 'remote')
    await cp(join(repoRoot, 'catalog', 'demo'), remote, { recursive: true, filter: (p) => !p.includes(`${join('demo', 'builds')}`) })
    const src = await api.addCatalog(join(remote, 'catalog.json'))
    await api.addFromCatalog(src.id, 'dev.mossbyte.hollow-pines')

    const custom = join(tmp.path, 'custom')
    await mkdir(custom)
    await writeFile(
      join(custom, 'hollow-pines.json'),
      JSON.stringify({ schema: 'launchplay.metadata/v1', provider: { name: 'My notes' }, results: [{ id: 'hp', title: 'Hollow Pines', description: 'My own description', tags: ['Snow'] }] })
    )
    await api.updatePluginConfig(METADATA_PLUGIN_ID, { sources: [`${pathToFileURL(custom).href}/{{slug}}.json`] })
    const [hit] = (await api.searchMetadata({ query: 'Hollow Pines' })).results
    const g = await api.applyMetadata('dev.mossbyte.hollow-pines', hit, { fields: ['info', 'genres'], query: 'Hollow Pines' })
    expect(g.manifest).toMatchObject({ description: 'My own description', tags: ['Snow'], developer: 'Mossbyte' })

    // The catalog changes the manifest upstream; the picked details are put back on top.
    const file = join(remote, 'games', 'hollow-pines', 'manifest.json')
    const m = JSON.parse(await readFile(file, 'utf8'))
    await writeFile(file, JSON.stringify({ ...m, description: 'Upstream text', tagline: 'New tagline' }))
    await api.syncCatalog(src.id)
    await expect.poll(async () => (await api.getGame('dev.mossbyte.hollow-pines'))?.manifest.tagline).toBe('New tagline')
    expect((await api.getGame('dev.mossbyte.hollow-pines'))?.manifest.description).toBe('My own description')
  })
})
