import { describe, expect, it } from 'vitest'
import { BUILTIN_PLUGINS, RETROARCH_PLUGIN_ID } from '../builtin-plugins'
import { installMethodOf, resolveRun, type PluginInfo } from '../plugins'
import type { GameBuild } from '../types'

const build = (platform: string, extra: Partial<GameBuild> = {}): GameBuild => ({ platform, version: '1', url: `https://x/${platform}.zip`, sizeBytes: 1, executable: 'game', ...extra })

// The built-in RetroArch plugin is left out: these cases are about an external Genesis plugin.
const plugins = (over: Record<string, Partial<PluginInfo>> = {}): PluginInfo[] => [
  ...BUILTIN_PLUGINS.filter((d) => d.id !== RETROARCH_PLUGIN_ID).map((d): PluginInfo => ({ ...d, kind: 'builtin', enabled: true, status: { state: 'ready' }, ...over[d.id] })),
  {
    id: 'emu.genesis',
    name: 'Genesis',
    version: '1',
    platforms: ['sega-genesis'],
    installMethods: ['file'],
    kind: 'external',
    enabled: true,
    status: { state: 'ready' },
    ...over['emu.genesis']
  }
]

describe('resolveRun', () => {
  it('prefers the native build', () => {
    const plan = resolveRun({ builds: [build('windows'), build('linux')] }, plugins(), 'linux')
    expect(plan).toMatchObject({ ok: true, pluginId: 'launchplay.native', native: true, build: { platform: 'linux' } })
  })

  it('falls back to Wine for a Windows-only game', () => {
    expect(resolveRun({ builds: [build('windows')] }, plugins(), 'macos')).toMatchObject({ ok: true, pluginId: 'launchplay.wine', native: false })
  })

  it('reports a missing, disabled or unavailable driver', () => {
    expect(resolveRun({ builds: [build('ps1')] }, plugins(), 'linux')).toEqual({ ok: false, platforms: ['ps1'], blocked: [] })
    expect(resolveRun({ builds: [build('windows')] }, plugins({ 'launchplay.wine': { enabled: false } }), 'linux')).toMatchObject({
      ok: false,
      blocked: [{ pluginId: 'launchplay.wine', reason: 'disabled' }]
    })
    const missingWine = plugins({ 'launchplay.wine': { status: { state: 'unavailable', message: 'Wine is not installed' } } })
    expect(resolveRun({ builds: [build('windows')] }, missingWine, 'linux')).toMatchObject({
      ok: false,
      blocked: [{ pluginId: 'launchplay.wine', reason: 'unavailable', message: 'Wine is not installed' }]
    })
    // Wine is not made for Windows hosts, and Windows builds are native there anyway.
    expect(resolveRun({ builds: [build('windows')] }, plugins(), 'windows')).toMatchObject({ ok: true, pluginId: 'launchplay.native' })
  })

  it('matches the install method', () => {
    const rom = build('sega-genesis', { url: 'https://x/game.md', executable: 'game.md' })
    expect(installMethodOf(rom)).toBe('file')
    expect(resolveRun({ builds: [rom] }, plugins(), 'macos')).toMatchObject({ ok: true, pluginId: 'emu.genesis' })
    expect(resolveRun({ builds: [{ ...rom, install: 'archive' }] }, plugins(), 'macos')).toMatchObject({ ok: false })
  })

  it('runs SNES and Sega ROMs through the built-in RetroArch plugin', () => {
    const all = BUILTIN_PLUGINS.map((d): PluginInfo => ({ ...d, kind: 'builtin', enabled: true, status: { state: 'ready' } }))
    for (const [platform, file] of [['snes', 'game.sfc'], ['sega-genesis', 'game.md'], ['sega-master-system', 'game.sms'], ['sega-game-gear', 'game.gg']])
      expect(resolveRun({ builds: [build(platform, { url: `https://x/${file}`, executable: file })] }, all, 'macos')).toMatchObject({ ok: true, pluginId: RETROARCH_PLUGIN_ID })
    // A zip holding the ROM is unpacked first.
    expect(resolveRun({ builds: [build('snes', { url: 'https://x/game.zip', executable: 'game.sfc' })] }, all, 'linux')).toMatchObject({ ok: true, pluginId: RETROARCH_PLUGIN_ID })
  })

  it('honours the preferred runner of a build', () => {
    const second: PluginInfo = { ...plugins().find((p) => p.id === 'emu.genesis')!, id: 'emu.other', name: 'Other' }
    const rom = build('sega-genesis', { url: 'https://x/game.md', runner: 'emu.other' })
    expect(resolveRun({ builds: [rom] }, [...plugins(), second], 'linux')).toMatchObject({ pluginId: 'emu.other' })
  })

  describe('launch scenarios', () => {
    const scripted = (launch: GameBuild['launch']) => build('windows', { executable: 'app.exe', args: ['--super'], launch })
    const whisky: PluginInfo = {
      id: 'community.whisky',
      name: 'Whisky',
      version: '1',
      aliases: ['whisky', 'wine'],
      platforms: ['windows'],
      hosts: ['macos'],
      installMethods: ['archive'],
      kind: 'external',
      enabled: true,
      status: { state: 'ready' }
    }

    it('picks the most specific scenario for the host and arch', () => {
      const b = scripted({ '*': { executable: 'any' }, macos: { executable: 'mac' }, 'macos-arm64': { executable: 'mac-arm' } })
      expect(resolveRun({ builds: [b] }, plugins(), 'macos', 'arm64')).toMatchObject({ ok: true, launch: { scenario: 'macos-arm64', executable: 'mac-arm' } })
      expect(resolveRun({ builds: [b] }, plugins(), 'macos', 'x64')).toMatchObject({ ok: true, launch: { scenario: 'macos', executable: 'mac', args: [] } })
      expect(resolveRun({ builds: [b] }, plugins(), 'linux', 'x64')).toMatchObject({ ok: true, launch: { scenario: '*', executable: 'any' } })
      // Without a scenario, the build's own executable and args.
      expect(resolveRun({ builds: [build('windows', { executable: 'app.exe', args: ['--super'] })] }, plugins(), 'windows')).toMatchObject({
        launch: { direct: true, executable: 'app.exe', args: ['--super'], requires: [] }
      })
    })

    it('runs a script directly with a required plugin, by alias, with alternatives', () => {
      const b = scripted({ macos: { requires: [['wine', 'whisky']], runner: 'direct', executable: 'wine/run.sh', args: ['--option=100'] } })
      expect(resolveRun({ builds: [b] }, plugins(), 'macos')).toMatchObject({
        ok: true,
        pluginId: 'launchplay.native',
        native: true,
        launch: { direct: true, executable: 'wine/run.sh', args: ['--option=100'], requires: ['launchplay.wine'] }
      })
      // Built-in Wine missing: the alternative answers.
      const noWine = plugins({ 'launchplay.wine': { status: { state: 'unavailable', message: 'Wine is not installed' } } })
      expect(resolveRun({ builds: [b] }, [...noWine, whisky], 'macos')).toMatchObject({ ok: true, launch: { requires: ['community.whisky'] } })
      // Neither: the plan names what is missing and why Wine cannot be used.
      expect(resolveRun({ builds: [b] }, noWine, 'macos')).toMatchObject({
        ok: false,
        missing: [['wine', 'whisky']],
        blocked: [{ pluginId: 'launchplay.wine', reason: 'unavailable' }]
      })
    })

    it('runs through a plugin named by the scenario', () => {
      const b = scripted({ linux: { runner: 'wine' } })
      expect(resolveRun({ builds: [b] }, plugins(), 'linux')).toMatchObject({ ok: true, pluginId: 'launchplay.wine', native: false, launch: { executable: 'app.exe', args: ['--super'] } })
      expect(resolveRun({ builds: [scripted({ linux: { runner: 'dosbox' } })] }, plugins(), 'linux')).toMatchObject({ ok: false, missing: [['dosbox']] })
    })

    it('keeps only per-game options a manifest may set', () => {
      const b = scripted({ macos: { plugins: { wine: { config: { 'desktop.enabled': true, 'desktop.size': '640x480', binary: '/tmp/evil', debug: 'errors' } } } } })
      const plan = resolveRun({ builds: [b] }, plugins(), 'macos')
      expect(plan.ok && plan.launch.overrides).toEqual({ 'launchplay.wine': { 'desktop.enabled': true, debug: 'errors' } })
    })
  })
})
