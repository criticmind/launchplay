import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiEvent } from '../../../shared/api'
import { createDiskBackend, type DiskBackend } from '../../backend/disk'
import { fileFetch, tempDir } from '../../backend/__tests__/helpers'

const CORE_EXT = process.platform === 'darwin' ? 'dylib' : 'so'

/** A Mega Drive ROM named .bin: only its header ("SEGA" at 0x100) says what it is. */
function genesisRom(): Buffer {
  const b = Buffer.alloc(0x8000)
  b.write('SEGA GENESIS    ', 0x100, 'ascii')
  return b
}

/** A .zip with stored (uncompressed) entries. */
function zip(files: Record<string, Buffer>): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name)
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(n.length, 26)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(data.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(n.length, 28)
    cd.writeUInt32LE(offset, 42)
    locals.push(local, n, data)
    central.push(cd, n)
    offset += 30 + n.length + data.length
  }
  const cdBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(cdBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cdBuf, end])
}

/**
 * The built-in RetroArch plugin end to end: a ROM dropped on the launcher is recognized,
 * bound to the plugin, and started with the right core and gamepad layout (fake RetroArch).
 */
describe.skipIf(process.platform === 'win32')('RetroArch plugin', () => {
  let tmp: Awaited<ReturnType<typeof tempDir>>
  let api: DiskBackend
  let events: ApiEvent[]
  let retroarch: string
  let cores: string

  beforeEach(async () => {
    tmp = await tempDir()
    api = createDiskBackend({
      dataDir: join(tmp.path, 'data'),
      platform: process.platform,
      arch: process.arch,
      fetch: fileFetch,
      dirs: { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: join(tmp.path, 'docs') },
      syncAfterMs: Infinity
    })
    await api.ready
    await api.updateSettings({ libraryPath: join(tmp.path, 'Games') })
    events = []
    api.onEvent((e) => events.push(e))
    retroarch = join(tmp.path, 'bin', 'retroarch')
    await mkdir(join(tmp.path, 'bin'), { recursive: true })
    await writeFile(retroarch, `#!/bin/sh\nprintf '%s\\n' "$@" > "${retroarch}.out"\n`)
    await chmod(retroarch, 0o755)
    cores = join(tmp.path, 'cores')
    await mkdir(cores, { recursive: true })
  })
  afterEach(() => tmp.cleanup())

  async function run(id: string): Promise<string[]> {
    await api.launch(id)
    await waitFor(() => events.some((e) => e.type === 'running-changed' && e.running.length === 0))
    events = []
    return (await readFile(`${retroarch}.out`, 'utf8')).trim().split('\n')
  }

  it('says what is missing: RetroArch, then a core', async () => {
    await api.updatePluginConfig('launchplay.retroarch', { retroarch: join(tmp.path, 'none') })
    const status = async () => (await api.listPlugins()).find((p) => p.id === 'launchplay.retroarch')!.status
    expect(await status()).toEqual({ state: 'unavailable', message: `RetroArch not found at ${join(tmp.path, 'none')}` })
    await api.updatePluginConfig('launchplay.retroarch', { retroarch, coresDir: cores })
    expect(await status()).toMatchObject({ state: 'unavailable', message: expect.stringMatching(/no cores/) })
    await writeFile(join(cores, `picodrive_libretro.${CORE_EXT}`), '')
    await api.refreshPlugins()
    expect(await status()).toEqual({ state: 'ready' })
  })

  it('recognizes a ROM, binds it to RetroArch and starts it with the core and gamepad layout', async () => {
    await writeFile(join(cores, `genesis_plus_gx_libretro.${CORE_EXT}`), '')
    await writeFile(join(cores, `picodrive_libretro.${CORE_EXT}`), '')
    await api.updatePluginConfig('launchplay.retroarch', { retroarch, coresDir: cores, fullscreen: false })

    const roms = join(tmp.path, 'roms')
    await mkdir(roms, { recursive: true })
    const path = join(roms, 'Sonic The Hedgehog (USA, Europe).bin')
    await writeFile(path, genesisRom())
    const c = await api.inspectImport(path)
    expect(c).toMatchObject({ kind: 'rom', platform: 'sega-genesis', executables: ['Sonic The Hedgehog (USA, Europe).bin'], suggested: { title: 'Sonic The Hedgehog' } })

    // Kept where it is, like a ROM collection.
    const g = await api.importGame({ path, kind: c.kind, platform: c.platform, title: 'Sonic', developer: '', genres: [], version: '', executable: c.executables[0], mode: 'in-place', restoreSaves: false, favorite: false })
    expect(g.manifest.builds[0]).toMatchObject({ platform: 'sega-genesis', executable: 'Sonic The Hedgehog (USA, Europe).bin' })
    expect(g.state.install).toMatchObject({ kind: 'installed', path: roms })
    expect(g.run).toMatchObject({ ok: true, pluginId: 'launchplay.retroarch' })

    expect(await run(g.manifest.id)).toEqual(['-L', join(cores, `genesis_plus_gx_libretro.${CORE_EXT}`), path])

    // Another core, fullscreen, and a changed gamepad layout: the bottom button presses Genesis A.
    await api.updatePluginConfig('launchplay.retroarch', { 'core.genesis': 'picodrive', fullscreen: true, 'gamepad.genesis.b': 'A', 'gamepad.genesis.y': 'B' })
    const args = await run(g.manifest.id)
    const cfg = join(tmp.path, 'data', 'plugin-data', 'launchplay.retroarch', 'remaps', g.manifest.id, 'launchplay.cfg')
    expect(args).toEqual(['-L', join(cores, `picodrive_libretro.${CORE_EXT}`), '--fullscreen', '--appendconfig', cfg, path])
    expect(await readFile(cfg, 'utf8')).toContain('config_save_on_exit = "false"')
    const rmp = await readFile(join(cfg, '..', 'PicoDrive', 'PicoDrive.rmp'), 'utf8')
    expect(rmp.split('\n').filter((l) => l.startsWith('input_player1_'))).toEqual(['input_player1_btn_b = "1"', 'input_player1_btn_y = "0"'])

    // A missing core is named.
    await api.updatePluginConfig('launchplay.retroarch', { 'core.genesis': 'blastem' })
    await expect(api.launch(g.manifest.id)).rejects.toThrow(/install BlastEm in RetroArch/)
  })

  it('finds the ROM inside a zip and unpacks it into the library', async () => {
    await writeFile(join(cores, `snes9x_libretro.${CORE_EXT}`), '')
    await api.updatePluginConfig('launchplay.retroarch', { retroarch, coresDir: cores, fullscreen: false })
    const path = join(tmp.path, 'Super Game (USA).zip')
    await writeFile(path, zip({ 'Super Game (USA).sfc': Buffer.alloc(1024), 'readme.txt': Buffer.from('hi') }))
    const c = await api.inspectImport(path)
    expect(c).toMatchObject({ kind: 'archive', platform: 'snes', executables: ['Super Game (USA).sfc'] })
    const g = await api.importGame({ path, kind: c.kind, platform: c.platform, title: 'Super Game', developer: '', genres: [], version: '', executable: c.executables[0], mode: 'copy', restoreSaves: false, favorite: false })
    expect(g.run).toMatchObject({ ok: true, pluginId: 'launchplay.retroarch' })
    expect(await run(g.manifest.id)).toEqual(['-L', join(cores, `snes9x_libretro.${CORE_EXT}`), join(tmp.path, 'Games', g.manifest.id, 'Super Game (USA).sfc')])
  })
})

async function waitFor(check: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out')
    await new Promise((r) => setTimeout(r, 50))
  }
}
