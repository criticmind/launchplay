import { describe, expect, it } from 'vitest'
import { BUILTIN_PLUGINS } from '../builtin-plugins'
import { installMethodOf, resolveRun, type PluginInfo } from '../plugins'
import type { GameBuild } from '../types'

const build = (platform: string, extra: Partial<GameBuild> = {}): GameBuild => ({ platform, version: '1', url: `https://x/${platform}.zip`, sizeBytes: 1, executable: 'game', ...extra })

const plugins = (over: Record<string, Partial<PluginInfo>> = {}): PluginInfo[] => [
  ...BUILTIN_PLUGINS.map((d): PluginInfo => ({ ...d, kind: 'builtin', enabled: true, status: { state: 'ready' }, ...over[d.id] })),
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

  it('honours the preferred runner of a build', () => {
    const second: PluginInfo = { ...plugins().find((p) => p.id === 'emu.genesis')!, id: 'emu.other', name: 'Other' }
    const rom = build('sega-genesis', { url: 'https://x/game.md', runner: 'emu.other' })
    expect(resolveRun({ builds: [rom] }, [...plugins(), second], 'linux')).toMatchObject({ pluginId: 'emu.other' })
  })
})
