import { describe, expect, it } from 'vitest'
import { canInstallAgain, importRecord, isKeptInPlace, migrateImportedFrom } from '../library'
import type { GameState } from '../types'

const state = (over: Partial<GameState>): GameState => ({
  id: 'local.x',
  catalogId: null,
  manifestUrl: 'local:',
  addedAt: '2026-01-01T00:00:00Z',
  favorite: false,
  playtimeMinutes: 0,
  install: { kind: 'installed', version: '1.0', path: '/games/x', sizeBytes: 1, installedAt: '2026-01-01T00:00:00Z' },
  ...over
})

describe('import records', () => {
  it('stores the mode that was actually used and whether installer files came along', () => {
    expect(importRecord({ path: '/a', kind: 'folder', mode: 'in-place' }, 't')).toMatchObject({ mode: 'in-place', hasInstallFiles: false })
    // Archives are always unpacked into the library, even when "keep where it is" was picked.
    expect(importRecord({ path: '/a.zip', kind: 'archive', mode: 'in-place' }, 't')).toMatchObject({ mode: 'copy', hasInstallFiles: true })
    expect(importRecord({ path: '/a.exe', kind: 'executable', mode: 'copy' }, 't')).toMatchObject({ mode: 'copy', hasInstallFiles: false })
  })

  it('fills old entries from where the files are', () => {
    const inside = (p: string) => p.startsWith('/lib/')
    const outside = state({ importedFrom: { path: '/home/me/Game', kind: 'folder', importedAt: 't' }, install: { kind: 'installed', version: '1', path: '/home/me/Game', sizeBytes: 1, installedAt: 't' } })
    expect(migrateImportedFrom(outside, inside)).toBe(true)
    expect(outside.importedFrom).toMatchObject({ mode: 'in-place', hasInstallFiles: false })
    expect(isKeptInPlace(outside)).toBe(true)

    const copied = state({ importedFrom: { path: '/dl/game.zip', kind: 'archive', importedAt: 't' }, install: { kind: 'installed', version: '1', path: '/lib/game', sizeBytes: 1, installedAt: 't' } })
    migrateImportedFrom(copied, inside)
    expect(copied.importedFrom).toMatchObject({ mode: 'copy', hasInstallFiles: true })
    expect(isKeptInPlace(copied)).toBe(false)
    expect(migrateImportedFrom(copied, inside)).toBe(false)
  })

  it('knows which games can be installed again', () => {
    expect(canInstallAgain(state({ manifestUrl: 'https://x/manifest.json', importedFrom: { path: '/g', kind: 'folder', importedAt: 't' } }))).toBe(true)
    expect(canInstallAgain(state({ importedFrom: { path: '/g.zip', kind: 'archive', importedAt: 't', mode: 'copy', hasInstallFiles: true } }))).toBe(true)
    expect(canInstallAgain(state({ importedFrom: { path: '/g', kind: 'folder', importedAt: 't', mode: 'copy', hasInstallFiles: false } }))).toBe(false)
  })
})
