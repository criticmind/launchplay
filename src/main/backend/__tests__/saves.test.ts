import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyIn, copyOut, globToRegExp, resolveLocations, splitPattern, type StoredBackup } from '../saves'
import { tempDir } from './helpers'

describe('save paths', () => {
  it('splits a path into a root and a pattern', () => {
    expect(splitPattern('{appData}/Game/Saves/*')).toEqual({ template: '{appData}/Game/Saves', pattern: '*' })
    expect(splitPattern('{home}/Game/profile.dat')).toEqual({ template: '{home}/Game/profile.dat', pattern: '**' })
    expect(splitPattern('{installDir}\\saves\\**\\*.sav')).toEqual({ template: '{installDir}/saves', pattern: '**/*.sav' })
  })
  it('matches globs', () => {
    expect(globToRegExp('*.sav').test('a.sav')).toBe(true)
    expect(globToRegExp('*.sav').test('x/a.sav')).toBe(false)
    expect(globToRegExp('**/*.sav').test('x/y/a.sav')).toBe(true)
    expect(globToRegExp('**/*.sav').test('a.sav')).toBe(true)
  })
  it('resolves locations for the platform', () => {
    const dirs = { home: '/h', appData: '/h/.config', documents: '/h/Documents' }
    const saves = [
      { platform: 'windows' as const, path: '{appData}/W/*' },
      { platform: 'linux' as const, path: '{appData}/L/*' },
      { platform: 'all' as const, path: '{installDir}/saves/*' }
    ]
    expect(resolveLocations(saves, 'linux', dirs).map((l) => l.root)).toEqual(['/h/.config/L'])
    expect(resolveLocations(saves, 'linux', dirs, '/games/x').map((l) => l.root)).toEqual(['/h/.config/L', '/games/x/saves'])
  })
})

describe('copyOut / copyIn', () => {
  let tmp: Awaited<ReturnType<typeof tempDir>>
  beforeEach(async () => (tmp = await tempDir()))
  afterEach(() => tmp.cleanup())

  it('round-trips save files and replaces what is there', async () => {
    const dirs = { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: tmp.path }
    const saveDir = join(dirs.appData, 'Game', 'Saves')
    await mkdir(join(saveDir, 'slot1'), { recursive: true })
    await writeFile(join(saveDir, 'a.sav'), 'A')
    await writeFile(join(saveDir, 'slot1', 'b.sav'), 'B')
    const locs = resolveLocations([{ platform: 'all', path: '{appData}/Game/Saves/*' }], 'linux', dirs)

    const dest = join(tmp.path, 'backup')
    expect(await copyOut(locs, dest)).toEqual({ sizeBytes: 2, fileCount: 2 })

    await writeFile(join(saveDir, 'a.sav'), 'changed')
    await writeFile(join(saveDir, 'new.sav'), 'N')
    const backup = { roots: locs.map(({ template, pattern }) => ({ template, pattern })) } as StoredBackup
    await copyIn(dest, backup, dirs)
    expect((await readdir(saveDir)).sort()).toEqual(['a.sav', 'slot1'])
    expect(await readFile(join(saveDir, 'a.sav'), 'utf8')).toBe('A')
  })

  it('returns null when there is nothing to copy', async () => {
    const dirs = { home: tmp.path, appData: tmp.path, documents: tmp.path }
    const locs = resolveLocations([{ platform: 'all', path: '{appData}/Nothing/*' }], 'linux', dirs)
    expect(await copyOut(locs, join(tmp.path, 'b'))).toBeNull()
  })
})
