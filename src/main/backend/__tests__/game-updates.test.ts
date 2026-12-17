import { chmod, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiEvent } from '../../../shared/api'
import { createDiskBackend, type DiskBackend } from '../disk'
import { fileFetch, tempDir } from './helpers'

const platform = process.platform === 'darwin' ? 'macos' : 'linux'

describe.skipIf(process.platform === 'win32')('game updates', () => {
  let tmp: Awaited<ReturnType<typeof tempDir>>
  let api: DiskBackend
  let root: string
  let events: ApiEvent[]
  const installDir = () => join(tmp.path, 'Games', 'test.game')

  /** Writes the remote manifest: one single-file build of the given version, plus extra build fields. */
  async function publish(version: string, file: string, extra: Record<string, unknown> = {}) {
    await writeFile(
      join(root, 'manifest.json'),
      JSON.stringify({
        id: 'test.game',
        title: 'Test Game',
        media: { poster: 'poster.svg' },
        builds: [{ platform, version, url: file, install: 'file', sizeBytes: 0, executable: 'game.sh', ...extra }],
        saves: [{ platform: 'all', path: '{installDir}/saves/*' }]
      })
    )
  }

  async function script(name: string, body: string) {
    await writeFile(join(root, name), `#!/bin/sh\n${body}\n`)
    await chmod(join(root, name), 0o755)
  }

  const finished = () => events.filter((e): e is Extract<ApiEvent, { type: 'install-finished' }> => e.type === 'install-finished')

  async function installV1() {
    await script('game-1.sh', 'echo one')
    await publish('1.0', 'game-1.sh')
    const src = await api.addCatalog(pathToFileURL(join(root, 'catalog.json')).href)
    await api.addFromCatalog(src.id, 'test.game')
    await api.install('test.game')
    await waitFor(() => finished().length === 1)
    // The game made a save inside its folder, and some other file.
    await mkdir(join(installDir(), 'saves'), { recursive: true })
    await writeFile(join(installDir(), 'saves', 'slot.sav'), 'progress')
    await writeFile(join(installDir(), 'old-only.txt'), 'x')
  }

  beforeEach(async () => {
    tmp = await tempDir()
    root = join(tmp.path, 'remote')
    await mkdir(root, { recursive: true })
    await writeFile(join(root, 'poster.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    await writeFile(join(root, 'catalog.json'), JSON.stringify({ id: 'test', name: 'Test', games: [{ id: 'test.game', manifest: 'manifest.json' }] }))
    const dirs = { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: join(tmp.path, 'docs') }
    api = createDiskBackend({ dataDir: join(tmp.path, 'data'), platform: process.platform, arch: process.arch, fetch: fileFetch, dirs, syncAfterMs: Infinity, refreshTickMs: 0 })
    await api.ready
    await api.updateSettings({ libraryPath: join(tmp.path, 'Games') })
    events = []
    api.onEvent((e) => events.push(e))
  })
  afterEach(async () => {
    api.close()
    await tmp.cleanup()
  })

  it('finds a new version and replaces the old files, keeping saves in the game folder', async () => {
    await installV1()
    expect(await api.checkGameUpdates()).toMatchObject({ checked: 1, updates: [], failed: [] })

    await script('game-2.sh', 'echo two')
    await publish('2.0', 'game-2.sh')
    expect(await api.checkGameUpdates('test.game')).toMatchObject({ updates: ['test.game'] })
    expect((await api.getGame('test.game'))?.state.install).toMatchObject({ kind: 'update-available', version: '1.0', latest: '2.0' })

    await api.updateGame('test.game')
    await waitFor(() => finished().length === 2)
    expect(finished()[1]).toEqual({ type: 'install-finished', id: 'test.game', update: { from: '1.0', to: '2.0' } })
    expect((await api.getGame('test.game'))?.state.install).toMatchObject({ kind: 'installed', version: '2.0', path: installDir() })
    expect(await readFile(join(installDir(), 'game.sh'), 'utf8')).toContain('echo two')
    expect(await readFile(join(installDir(), 'saves', 'slot.sav'), 'utf8')).toBe('progress')
    expect((await readdir(installDir())).sort()).toEqual(['game.sh', 'saves'])
    expect(await readdir(join(tmp.path, 'Games'))).toEqual(['test.game'])
    expect((await api.listSaveBackups('test.game')).map((b) => b.reason)).toEqual(['before-update'])
  })

  it('runs the update command of the manifest instead of downloading the build', async () => {
    await script('game-1.sh', 'echo "$1 $2 $LP_UPDATE_FROM $LP_UPDATE_TO" > "$(dirname "$0")/updated.txt"')
    await publish('1.0', 'game-1.sh')
    const src = await api.addCatalog(pathToFileURL(join(root, 'catalog.json')).href)
    await api.addFromCatalog(src.id, 'test.game')
    await api.install('test.game')
    await waitFor(() => finished().length === 1)

    // The new build's file does not exist: the command must do the update on its own.
    await publish('2.0', 'missing.sh', { update: { '*': { executable: 'game.sh', args: '{previousVersion} {version}' } } })
    await api.checkGameUpdates()
    await api.updateGame('test.game')
    await waitFor(() => finished().length === 2)
    expect(finished()[1].error).toBeUndefined()
    expect(await readFile(join(installDir(), 'updated.txt'), 'utf8')).toBe('1.0 2.0 1.0 2.0\n')
    expect((await api.getGame('test.game'))?.state.install).toMatchObject({ kind: 'installed', version: '2.0' })
  })

  it('puts the old version back when the update fails', async () => {
    await installV1()
    await publish('2.0', 'missing.sh')
    await api.checkGameUpdates()
    await api.updateGame('test.game')
    await waitFor(() => finished().length === 2)
    expect(finished()[1]).toMatchObject({ id: 'test.game', error: expect.stringMatching(/404/), update: { from: '1.0', to: '2.0' } })
    expect((await api.getGame('test.game'))?.state.install).toMatchObject({ kind: 'update-available', version: '1.0', latest: '2.0' })
    expect(await readFile(join(installDir(), 'game.sh'), 'utf8')).toContain('echo one')
    expect(await readFile(join(installDir(), 'old-only.txt'), 'utf8')).toBe('x')
    expect(await readdir(join(tmp.path, 'Games'))).toEqual(['test.game'])
  })

  it('goes back to the old version when the app quit during an update', async () => {
    await installV1()
    await publish('2.0', 'missing.sh')
    await api.checkGameUpdates()
    const before = (await api.getGame('test.game'))!.state
    api.close()
    // What a quit in the middle of the download leaves: the old folder moved aside, a partial new one.
    const gameDir = join(tmp.path, 'data', 'games', 'test.game')
    await writeFile(join(gameDir, 'install.previous.json'), JSON.stringify(before.install))
    await writeFile(join(gameDir, 'state.json'), JSON.stringify({ ...before, install: { kind: 'installing', progress: 0.5, from: '1.0' } }))
    await rename(installDir(), `${installDir()}.previous`)
    await mkdir(installDir())
    await writeFile(join(installDir(), 'partial'), '')

    api = createDiskBackend({ dataDir: join(tmp.path, 'data'), platform: process.platform, arch: process.arch, fetch: fileFetch, syncAfterMs: Infinity, refreshTickMs: 0 })
    await api.ready
    expect((await api.getGame('test.game'))?.state.install).toMatchObject({ kind: 'update-available', version: '1.0', latest: '2.0' })
    expect(await readFile(join(installDir(), 'game.sh'), 'utf8')).toContain('echo one')
    expect(await readdir(join(tmp.path, 'Games'))).toEqual(['test.game'])
  })

  it('installs a found update on its own when the settings say so', async () => {
    await installV1()
    await api.updateSettings({ gameUpdates: { autoInstall: true } })
    await script('game-2.sh', 'echo two')
    await publish('2.0', 'game-2.sh')
    await api.checkGameUpdates()
    await waitFor(() => finished().length === 2)
    expect((await api.getGame('test.game'))?.state.install).toMatchObject({ kind: 'installed', version: '2.0' })
  })
})

async function waitFor(check: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out')
    await new Promise((r) => setTimeout(r, 50))
  }
}
