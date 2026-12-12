import { chmod, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiEvent } from '../../../shared/api'
import { createDiskBackend, type DiskBackend } from '../../backend/disk'
import { fileFetch, repoRoot, tempDir } from '../../backend/__tests__/helpers'

/**
 * Plugins end to end on the disk backend, with fake Wine and RetroArch: shell scripts that
 * write the arguments and environment they were started with.
 */
describe.skipIf(process.platform === 'win32')('plugins on the disk backend', () => {
  let tmp: Awaited<ReturnType<typeof tempDir>>
  let api: DiskBackend
  let events: ApiEvent[]
  const make = () =>
    createDiskBackend({
      dataDir: join(tmp.path, 'data'),
      platform: process.platform,
      arch: process.arch,
      fetch: fileFetch,
      dirs: { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: join(tmp.path, 'docs') },
      syncAfterMs: Infinity
    })

  /** A script that records "$@" and selected env vars into out.txt next to it. */
  async function fakeProgram(name: string) {
    const p = join(tmp.path, 'bin', name)
    await mkdir(join(tmp.path, 'bin'), { recursive: true })
    await writeFile(p, `#!/bin/sh\nprintf '%s\\n' "$@" > "${p}.out"\necho "WINEPREFIX=$WINEPREFIX" >> "${p}.out"\n`)
    await chmod(p, 0o755)
    return p
  }

  /** A catalog with one game whose only build is for `platform`. */
  async function catalogWith(platform: string, file: string, install?: string) {
    const root = join(tmp.path, 'remote', platform)
    await mkdir(root, { recursive: true })
    await writeFile(join(root, file), 'game data')
    await writeFile(join(root, 'poster.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    const id = `test.${platform}`
    await writeFile(
      join(root, 'manifest.json'),
      JSON.stringify({ id, title: `Game for ${platform}`, media: { poster: 'poster.svg' }, builds: [{ platform, install, version: '1.0', url: file, executable: file }] })
    )
    await writeFile(join(root, 'catalog.json'), JSON.stringify({ id: `cat-${platform}`, name: platform, games: [{ id, manifest: 'manifest.json' }] }))
    const src = await api.addCatalog(pathToFileURL(join(root, 'catalog.json')).href)
    return api.addFromCatalog(src.id, id)
  }

  async function installAndRun(id: string) {
    await api.install(id)
    await waitFor(() => events.some((e) => e.type === 'install-finished' && e.id === id))
    const finished = events.find((e) => e.type === 'install-finished' && e.id === id)
    expect(finished).toEqual({ type: 'install-finished', id })
    await api.launch(id)
    await waitFor(() => events.some((e) => e.type === 'running-changed' && e.running.length === 0))
  }

  beforeEach(async () => {
    tmp = await tempDir()
    api = make()
    await api.ready
    await api.updateSettings({ libraryPath: join(tmp.path, 'Games') })
    events = []
    api.onEvent((e) => events.push(e))
  })
  afterEach(() => tmp.cleanup())

  it('lists the built-in plugins and puts their options into the global settings', async () => {
    const list = await api.listPlugins()
    expect(list.map((p) => p.id)).toEqual(['launchplay.native', 'launchplay.wine', 'launchplay.retroarch', 'launchplay.metadata'])
    const settings = await api.getSettings()
    expect(settings.plugins['launchplay.wine'].config).toMatchObject({ prefix: { mode: 'per-game' }, desktop: { enabled: false, size: '1920x1080' } })
    await expect(api.setPluginEnabled('launchplay.native', false)).rejects.toThrow(/cannot be disabled/)
    await expect(api.updatePluginConfig('launchplay.wine', { 'desktop.size': '640x480' })).rejects.toThrow(/Invalid value/)
  })

  it('runs a Windows-only game through Wine with its options', async () => {
    const wine = await fakeProgram('wine64')
    await api.updatePluginConfig('launchplay.wine', { binary: wine, 'desktop.enabled': true, 'desktop.size': '1280x720' })
    const g = await catalogWith('windows', 'game.exe', 'file')
    const plan = (await api.getGame(g.manifest.id))!.run
    expect(plan).toMatchObject({ ok: true, pluginId: 'launchplay.wine', native: false })
    await installAndRun(g.manifest.id)
    const out = (await readFile(`${wine}.out`, 'utf8')).trim().split('\n')
    const exe = join(tmp.path, 'Games', 'test.windows', 'game.exe')
    expect(out).toEqual(['explorer', '/desktop=LaunchPlay,1280x720', exe, `WINEPREFIX=${join(tmp.path, 'data', 'plugin-data', 'launchplay.wine', 'prefixes', 'test.windows')}`])
    expect((await api.getGame(g.manifest.id))!.state.install).toMatchObject({ kind: 'installed', runner: 'launchplay.wine', platform: 'windows' })
    // The settings survive a restart, in settings.json.
    const again = make()
    await again.ready
    expect((await again.getSettings()).plugins['launchplay.wine'].config).toMatchObject({ binary: wine, desktop: { enabled: true } })
  })

  it('runs a game script directly with the environment of the plugins it requires', async () => {
    const wine = await fakeProgram('wine64')
    await api.updatePluginConfig('launchplay.wine', { binary: wine })
    const os = process.platform === 'darwin' ? 'macos' : 'linux'
    const root = join(tmp.path, 'remote', 'scripted')
    await mkdir(root, { recursive: true })
    // The game's own launcher script calls Wine itself; here it records what it was given.
    await writeFile(join(root, 'run.sh'), '#!/bin/sh\nprintf "%s\\n" "$@" "LP_WINE=$LP_WINE" "WINEPREFIX=$WINEPREFIX" "DESKTOP=$LP_WINE_DESKTOP" "MODE=$MODE" "PWD=$(pwd)" > "$0.out"\n')
    await writeFile(join(root, 'poster.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    await writeFile(
      join(root, 'manifest.json'),
      JSON.stringify({
        id: 'test.scripted',
        title: 'Scripted',
        media: { poster: 'poster.svg' },
        builds: [
          {
            platform: 'windows',
            install: 'file',
            version: '1.0',
            url: 'run.sh',
            // A single-file install keeps the file under the build's executable name.
            executable: 'run.sh',
            args: ['--super'],
            launch: {
              [os]: {
                requires: [['wine', 'whisky']],
                runner: 'direct',
                executable: 'run.sh',
                args: '--option=100 "{installDir}"',
                env: { MODE: 'fast' },
                cwd: '.',
                plugins: { wine: { config: { 'desktop.enabled': true, 'desktop.size': '1280x720', binary: '/tmp/not-allowed' } } }
              }
            }
          }
        ]
      })
    )
    await writeFile(join(root, 'catalog.json'), JSON.stringify({ id: 'cat-scripted', name: 'S', games: [{ id: 'test.scripted', manifest: 'manifest.json' }] }))
    const src = await api.addCatalog(pathToFileURL(join(root, 'catalog.json')).href)
    const g = await api.addFromCatalog(src.id, 'test.scripted')
    expect(g.run).toMatchObject({ ok: true, pluginId: 'launchplay.native', launch: { direct: true, requires: ['launchplay.wine'] } })
    await installAndRun('test.scripted')
    const dir = join(tmp.path, 'Games', 'test.scripted')
    const out = (await readFile(join(dir, 'run.sh.out'), 'utf8')).trim().split('\n')
    expect(out).toEqual([
      '--option=100',
      dir,
      `LP_WINE=${wine}`,
      `WINEPREFIX=${join(tmp.path, 'data', 'plugin-data', 'launchplay.wine', 'prefixes', 'test.scripted')}`,
      'DESKTOP=1280x720',
      'MODE=fast',
      // On macOS the temp folder is a symlink (/var -> /private/var) and pwd prints the real path.
      `PWD=${await realpath(dir)}`
    ])
    // The per-game override applied to this game only.
    expect((await api.getSettings()).plugins['launchplay.wine'].config).toMatchObject({ binary: wine, desktop: { enabled: false } })
  })

  it('says which driver is missing, and installs an external emulator plugin', async () => {
    // The built-in RetroArch plugin is pointed at a missing program, so a RetroArch on this machine does not count.
    const missing = join(tmp.path, 'no-retroarch')
    await api.updatePluginConfig('launchplay.retroarch', { retroarch: missing })
    const g = await catalogWith('sega-genesis', 'sonic.md')
    expect(g.run).toEqual({
      ok: false,
      platforms: ['sega-genesis'],
      blocked: [{ pluginId: 'launchplay.retroarch', pluginName: 'Retro consoles (RetroArch)', reason: 'unavailable', message: `RetroArch not found at ${missing}` }]
    })
    await expect(api.install(g.manifest.id)).rejects.toThrow(/needs Retro consoles \(RetroArch\): RetroArch not found/)

    const info = await api.installPlugin(join(repoRoot, 'plugins', 'retroarch-genesis'))
    expect(info).toMatchObject({ id: 'community.retroarch-genesis', kind: 'external' })
    const retroarch = await fakeProgram('retroarch')
    await api.updatePluginConfig(info.id, { retroarch, core: '/cores/genesis_plus_gx_libretro.so', fullscreen: false })
    expect((await api.getGame(g.manifest.id))!.run).toMatchObject({ ok: true, pluginId: info.id })
    await installAndRun(g.manifest.id)
    const out = (await readFile(`${retroarch}.out`, 'utf8')).trim().split('\n')
    expect(out.slice(0, 3)).toEqual(['-L', '/cores/genesis_plus_gx_libretro.so', join(tmp.path, 'Games', 'test.sega-genesis', 'sonic.md')])

    await api.removePlugin(info.id)
    expect((await api.listPlugins()).map((p) => p.id)).not.toContain(info.id)
    await expect(api.launch(g.manifest.id)).rejects.toThrow(/RetroArch not found/)
  })

  it('lists a broken external plugin with its error', async () => {
    const dir = join(tmp.path, 'data', 'plugins', 'broken')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'plugin.json'), '{"schema": "launchplay.plugin/v1"}')
    const again = make()
    await again.ready
    expect((await again.listPlugins()).find((p) => p.name === 'broken')?.status).toMatchObject({ state: 'error', message: expect.stringMatching(/"id"/) })
  })
})

async function waitFor(check: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out')
    await new Promise((r) => setTimeout(r, 50))
  }
}
