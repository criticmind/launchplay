import { describe, expect, it } from 'vitest'
import { pickBuild, toPlatform } from '../../../shared/builds'
import { detectKind, parseName, slugify } from '../../../shared/naming'

describe('parseName', () => {
  it('guesses title and version from a file name', () => {
    expect(parseName('rune-miners-v0.4.1-win64.zip')).toEqual({ title: 'Rune Miners', version: '0.4.1' })
  })
  it('keeps the version of a folder', () => {
    expect(parseName('Rune Miners v0.4.1', true)).toEqual({ title: 'Rune Miners', version: '0.4.1' })
  })
})

describe('detectKind', () => {
  it.each([
    ['game.zip', 'archive'],
    ['game.tar.gz', 'archive'],
    ['Setup.msi', 'installer'],
    ['Game.app', 'app-bundle'],
    ['game.exe', 'executable'],
    ['Game Folder', 'folder']
  ])('%s is %s', (name, kind) => expect(detectKind(name)).toBe(kind))
})

describe('slugify', () => {
  it('makes ids', () => expect(slugify('The Quiet Lighthouse!')).toBe('the-quiet-lighthouse'))
})

describe('pickBuild', () => {
  const builds = [
    { platform: 'macos', arch: 'universal', version: '1', url: 'u', sizeBytes: 0, executable: 'A.app' },
    { platform: 'windows', arch: 'x64', version: '1', url: 'w64', sizeBytes: 0, executable: 'a.exe' },
    { platform: 'windows', arch: 'arm64', version: '1', url: 'warm', sizeBytes: 0, executable: 'a.exe' }
  ] as const
  it('prefers the exact arch, then universal', () => {
    expect(pickBuild({ builds: [...builds] }, 'windows', 'arm64')?.url).toBe('warm')
    expect(pickBuild({ builds: [...builds] }, 'macos', 'arm64')?.url).toBe('u')
    expect(pickBuild({ builds: [...builds] }, 'linux', 'x64')).toBeUndefined()
  })
  it('maps Node platforms', () => {
    expect([toPlatform('darwin'), toPlatform('win32'), toPlatform('linux')]).toEqual(['macos', 'windows', 'linux'])
  })
})
