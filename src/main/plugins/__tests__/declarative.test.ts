import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { repoRoot } from '../../backend/__tests__/helpers'
import { expandArgs, parsePluginFile, PluginFileError } from '../declarative'
import { parseEnv, splitCommand } from '../util'

const minimal = { schema: 'launchplay.plugin/v1', id: 'x.emu', name: 'Emu', platforms: ['nes'], run: { command: 'emu', args: ['{game}'] } }

describe('plugin.json', () => {
  it('parses the example plugins in the repository', async () => {
    for (const dir of ['retroarch-genesis', 'duckstation-ps1']) {
      const file = parsePluginFile(JSON.parse(await readFile(join(repoRoot, 'plugins', dir, 'plugin.json'), 'utf8')))
      expect(file.platforms.length).toBeGreaterThan(0)
      expect(file.settings?.children.length).toBeGreaterThan(0)
    }
  })

  it('fills defaults and rejects bad files', () => {
    expect(parsePluginFile(minimal)).toMatchObject({ version: '0.0.0', installMethods: ['archive', 'file'], run: { command: ['emu'] } })
    expect(() => parsePluginFile({ ...minimal, id: 'launchplay.fake' })).toThrow(/reserved/)
    expect(() => parsePluginFile({ ...minimal, install: ['installer'] })).toThrow(PluginFileError)
    expect(() => parsePluginFile({ ...minimal, hosts: ['amiga'] })).toThrow(/hosts/)
    expect(() => parsePluginFile({ ...minimal, settings: { children: [{ type: 'select', key: 'a', title: 'A' }] } })).toThrow(/options/)
  })

  it('expands arguments from templates and settings', () => {
    const ctx = { config: { core: '/cores/gx.so', fullscreen: false, mode: 'pal', extra: ['--a', '--b'], empty: '' } }
    const args = expandArgs(
      [
        { if: 'core', args: ['-L', '{config.core}'] },
        { if: 'fullscreen', args: ['--fullscreen'] },
        { if: 'mode', equals: 'pal', args: ['--pal'] },
        '{config.extra}',
        '{config.empty}',
        '{game}'
      ],
      { game: '/games/sonic.md' },
      ctx
    )
    expect(args).toEqual(['-L', '/cores/gx.so', '--pal', '--a', '--b', '/games/sonic.md'])
  })

  it('parses env lines and command lines', () => {
    expect(parseEnv(['A=1', 'B = x=y', '# C=2', 'bad', '1X=3'])).toEqual({ A: '1', B: ' x=y' })
    expect(splitCommand('mangohud --dlsym "a b"')).toEqual(['mangohud', '--dlsym', 'a b'])
  })
})
