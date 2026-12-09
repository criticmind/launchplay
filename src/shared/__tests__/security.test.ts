import { describe, expect, it } from 'vitest'
import { gameSecurity, summarizeSecurity } from '../security'
import type { GameBuild, GameManifest } from '../types'

const build = (sha256?: string): GameBuild => ({ platform: 'linux', version: '1', url: 'x', sizeBytes: 0, executable: 'x', ...(sha256 ? { sha256 } : {}) })
const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

describe('security claims', () => {
  it('takes the worst result among claims that apply', () => {
    expect(summarizeSecurity(undefined)).toBeNull()
    expect(summarizeSecurity([{ scanner: 'X', result: 'clean' }])?.level).toBe('clean')
    expect(summarizeSecurity([{ scanner: 'X', result: 'clean' }, { scanner: 'Y', result: 'warning' }])?.level).toBe('warning')
    expect(summarizeSecurity([{ scanner: 'X', result: 'malicious', sha256: B }, { scanner: 'Y', result: 'clean' }], [A])?.level).toBe('clean')
  })
  it('does not vouch for files that are not the builds', () => {
    const s = summarizeSecurity([{ scanner: 'X', result: 'clean', sha256: B }], [A])
    expect(s?.level).toBe('unmatched')
    expect(s?.claims[0].applies).toBe(false)
    expect(summarizeSecurity([{ scanner: 'X', result: 'clean', sha256: A.toUpperCase() }], [A])?.level).toBe('clean')
  })
  it('collects build claims for the game', () => {
    const m = { builds: [{ ...build(A), security: [{ scanner: 'ClamAV', result: 'clean' }] }] } as unknown as GameManifest
    expect(gameSecurity(m)).toMatchObject({ level: 'clean', claims: [{ scanner: 'ClamAV', sha256: A, applies: true }] })
  })
})
