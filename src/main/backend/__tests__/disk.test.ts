import { chmod, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiEvent } from '../../../shared/api'
import { createDiskBackend, type DiskBackend } from '../disk'
import { mediaPath } from '../media'
import { Storage } from '../storage'
import { fileFetch, repoRoot, tempDir } from './helpers'

const DEMO = join(repoRoot, 'catalog', 'demo', 'catalog.json')

describe('disk backend', () => {
  let tmp: Awaited<ReturnType<typeof tempDir>>
  let api: DiskBackend
  let dirs: { home: string; appData: string; documents: string }
  const make = () =>
    createDiskBackend({ dataDir: join(tmp.path, 'data'), platform: process.platform, arch: process.arch, fetch: fileFetch, dirs, syncAfterMs: Infinity })

  beforeEach(async () => {
    tmp = await tempDir()
    dirs = { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: join(tmp.path, 'docs') }
    api = make()
    await api.ready
    await api.updateSettings({ libraryPath: join(tmp.path, 'Games') })
  })
  afterEach(() => tmp.cleanup())

  it('connects a catalog by local path and caches its posters', async () => {
    const src = await api.addCatalog(DEMO)
    expect(src).toMatchObject({ id: 'launchplay-demo', status: 'ok', gameCount: 6 })
    const cat = await api.getCatalog(src.id)
    expect(cat?.games[0].poster).toMatch(/^lp-media:\/\/local\/catalogs\/launchplay-demo\/media\//)
    // Connecting the same URL again returns the existing source.
    expect((await api.addCatalog(DEMO)).id).toBe(src.id)
  })

  it('keeps a game added without copying in place and removes only its entry', async () => {
    const folder = join(tmp.path, 'MyGame')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'game.sh'), '#!/bin/sh\n')
    const g = await api.importGame({ path: folder, kind: 'folder', title: 'My Game', developer: '', genres: [], version: '1.0', executable: 'game.sh', mode: 'in-place', restoreSaves: false, favorite: false })
    expect(g.state.importedFrom).toMatchObject({ mode: 'in-place', hasInstallFiles: false })
    expect(g.state.install).toMatchObject({ kind: 'installed', path: folder })

    await api.removeFromLibrary(g.manifest.id)
    expect(await api.listGames()).toEqual([])
    expect(await readFile(join(folder, 'game.sh'), 'utf8')).toBe('#!/bin/sh\n')
  })

  it('gives a copied game kept in the library its files back when it is added again', async () => {
    const folder = join(tmp.path, 'Copy')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'game.sh'), '')
    const req = { path: folder, kind: 'folder' as const, title: 'Copy Game', developer: '', genres: [], version: '1.0', executable: 'game.sh', mode: 'copy' as const, restoreSaves: false, favorite: false }
    const g = await api.importGame(req)
    expect(g.state.importedFrom).toMatchObject({ mode: 'copy', hasInstallFiles: false })
    await api.uninstall(g.manifest.id, { backupSaves: false })
    expect(await readFile(join(folder, 'game.sh'), 'utf8')).toBe('')

    const again = await api.importGame(req)
    expect(again.manifest.id).toBe(g.manifest.id)
    expect(again.state.install.kind).toBe('installed')
    expect(await api.listGames()).toHaveLength(1)
  })

  it('fills the import mode of entries saved by older versions', async () => {
    const folder = join(tmp.path, 'Old')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'game.sh'), '')
    const g = await api.importGame({ path: folder, kind: 'folder', title: 'Old', developer: '', genres: [], version: '1.0', executable: 'game.sh', mode: 'in-place', restoreSaves: false, favorite: false })
    const statePath = join(tmp.path, 'data', 'games', g.manifest.id, 'state.json')
    const raw = JSON.parse(await readFile(statePath, 'utf8'))
    delete raw.importedFrom.mode
    delete raw.importedFrom.hasInstallFiles
    await writeFile(statePath, JSON.stringify(raw))

    const again = make()
    await again.ready
    const [loaded] = await again.listGames()
    expect(loaded.state.importedFrom).toMatchObject({ mode: 'in-place', hasInstallFiles: false })
    expect(JSON.parse(await readFile(statePath, 'utf8')).importedFrom.mode).toBe('in-place')
  })

  it('reports a catalog that cannot be fetched', async () => {
    await expect(api.addCatalog(join(tmp.path, 'missing.json'))).rejects.toThrow(/404/)
    expect(await api.listCatalogs()).toEqual([])
  })

  it('adds a game with local media and keeps it across restarts', async () => {
    const src = await api.addCatalog(DEMO)
    const g = await api.addFromCatalog(src.id, 'com.emberfall.ashen-crown')
    const storage = new Storage(join(tmp.path, 'data'))
    const poster = mediaPath(storage, g.manifest.media.poster)
    expect(poster).toBeTruthy()
    expect((await readFile(poster!)).length).toBeGreaterThan(1000)
    expect(g.manifest.media.screenshots).toHaveLength(3)
    await api.setFavorite(g.manifest.id, true)

    const again = make()
    await again.ready
    const [loaded] = await again.listGames()
    expect(loaded.state).toMatchObject({ id: 'com.emberfall.ashen-crown', favorite: true, catalogId: src.id })
    expect((await again.getSettings()).libraryPath).toBe(join(tmp.path, 'Games'))
  })

  it.skipIf(process.platform === 'win32')('installs a build, launches it and backs up its saves', async () => {
    // A catalog with one game whose build is a single script that writes a save file.
    const root = join(tmp.path, 'remote')
    const script = join(root, 'game.sh')
    await mkdir(root, { recursive: true })
    await writeFile(script, '#!/bin/sh\nmkdir -p "$1" && echo saved > "$1/slot.sav"\n')
    await chmod(script, 0o755)
    await writeFile(join(root, 'poster.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    const platform = process.platform === 'darwin' ? 'macos' : 'linux'
    await writeFile(
      join(root, 'manifest.json'),
      JSON.stringify({
        id: 'test.game',
        title: 'Test Game',
        media: { poster: 'poster.svg' },
        builds: [{ platform, version: '1.0', url: 'game.sh', sizeBytes: 0, executable: 'game.sh', args: ['{appData}/TestGame'] }],
        saves: [{ platform: 'all', path: '{appData}/TestGame/*' }]
      })
    )
    await writeFile(join(root, 'catalog.json'), JSON.stringify({ id: 'test', name: 'Test', games: [{ id: 'test.game', manifest: 'manifest.json' }] }))

    const events: ApiEvent[] = []
    api.onEvent((e) => events.push(e))
    const src = await api.addCatalog(pathToFileURL(join(root, 'catalog.json')).href)
    await api.addFromCatalog(src.id, 'test.game')
    await api.install('test.game')
    await waitFor(() => events.some((e) => e.type === 'install-finished'))
    const installed = await api.getGame('test.game')
    expect(installed?.state.install).toMatchObject({ kind: 'installed', version: '1.0', path: join(tmp.path, 'Games', 'test.game') })

    await api.launch('test.game')
    // The session ends, playtime is saved and an automatic backup is made.
    await waitFor(() => events.some((e) => e.type === 'saves-changed'))
    const backups = await api.listSaveBackups('test.game')
    expect(backups).toMatchObject([{ reason: 'auto', fileCount: 1 }])
    expect((await api.getGame('test.game'))?.state.lastPlayedAt).toBeTruthy()

    await api.uninstall('test.game', { backupSaves: true })
    expect(await readdir(join(tmp.path, 'Games'))).toEqual([])
    expect((await api.listSaveBackups('test.game')).map((b) => b.reason)).toEqual(['before-uninstall', 'auto'])

    await writeFile(join(dirs.appData, 'TestGame', 'slot.sav'), 'overwritten')
    await api.restoreSaves('test.game', backups[0].id)
    expect(await readFile(join(dirs.appData, 'TestGame', 'slot.sav'), 'utf8')).toBe('saved\n')
  })
})

async function waitFor(check: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out')
    await new Promise((r) => setTimeout(r, 50))
  }
}
