import { describe, expect, it } from 'vitest'
import { parseCatalog, parseManifest, resolveUrl, SchemaError } from '../schema'

describe('resolveUrl', () => {
  it('resolves relative links against the document', () => {
    expect(resolveUrl('games/a/manifest.json', 'https://x.dev/c/catalog.json')).toBe('https://x.dev/c/games/a/manifest.json')
    expect(resolveUrl('../../builds/b.zip', 'https://x.dev/c/games/a/manifest.json')).toBe('https://x.dev/c/builds/b.zip')
  })
  it('rejects other schemes', () => {
    expect(() => resolveUrl('javascript:alert(1)', 'https://x.dev/')).toThrow(SchemaError)
  })
})

describe('parseCatalog', () => {
  it('validates entries, resolves links and drops duplicates', () => {
    const c = parseCatalog(
      {
        schema: 'launchplay.catalog/v1',
        name: 'Test',
        games: [
          { id: 'a', manifest: 'a.json', poster: 'a.jpg' },
          { id: 'a', manifest: 'dup.json' },
          { id: 'b', manifest: 'https://cdn.dev/b.json', genres: ['RPG', 3, 'Soulslike'] }
        ]
      },
      'https://x.dev/catalog.json'
    )
    expect(c.games).toHaveLength(2)
    expect(c.games[0]).toMatchObject({ ref: { kind: 'manifest', url: 'https://x.dev/a.json' }, poster: 'https://x.dev/a.jpg' })
    expect(c.games[1].genres).toEqual(['rpg', 'Soulslike'])
  })
  it('falls back to the host name', () => {
    expect(parseCatalog({ games: [] }, 'http://nas.local:8080/catalog.json').info.name).toBe('nas.local')
  })
  it('rejects documents that are not catalogs', () => {
    expect(() => parseCatalog([], 'https://x.dev/')).toThrow(SchemaError)
    expect(() => parseCatalog({ games: [{ id: 'a' }] }, 'https://x.dev/')).toThrow(/manifest/)
    expect(() => parseCatalog({ schema: 'other/v9', games: [] }, 'https://x.dev/')).toThrow(/schema/)
  })
})

describe('parseManifest', () => {
  const base = 'https://x.dev/games/a/manifest.json'
  it('requires a poster and falls back to it for the hero', () => {
    const m = parseManifest({ id: 'a', title: 'A', media: { poster: 'p.jpg' } }, base)
    expect(m.media.hero).toBe('https://x.dev/games/a/p.jpg')
    expect(() => parseManifest({ id: 'a', title: 'A', media: {} }, base)).toThrow(/poster/)
  })
  it('keeps only usable builds', () => {
    const m = parseManifest(
      {
        id: 'a',
        title: 'A',
        media: { poster: 'p.jpg' },
        builds: [
          { platform: 'linux', url: 'a.zip', executable: 'a', version: '1.0', sizeBytes: 10 },
          { platform: 'Not a platform!', url: 'b.zip', executable: 'b' },
          { platform: 'windows', url: 'c.zip' }
        ]
      },
      base
    )
    expect(m.builds).toEqual([{ platform: 'linux', arch: undefined, version: '1.0', url: 'https://x.dev/games/a/a.zip', sizeBytes: 10, sha256: undefined, executable: 'a', args: undefined }])
  })
  it('accepts other platforms, install methods and preferred runners', () => {
    const m = parseManifest(
      {
        id: 'a',
        title: 'A',
        media: { poster: 'p.jpg' },
        builds: [{ platform: 'sega-genesis', install: 'file', runner: 'community.retroarch-genesis', url: 'rom.md', executable: 'rom.md' }]
      },
      base
    )
    expect(m.builds[0]).toMatchObject({ platform: 'sega-genesis', install: 'file', runner: 'community.retroarch-genesis' })
  })
  it('reads launch scenarios and splits string arguments', () => {
    const m = parseManifest(
      {
        id: 'a',
        title: 'A',
        media: { poster: 'p.jpg' },
        builds: [
          {
            platform: 'windows',
            url: 'a.zip',
            executable: 'app.exe',
            args: '--super "two words"',
            launch: {
              macos: { requires: [['wine', 'whisky'], 'Bad Name'], runner: 'direct', executable: 'wine/run.sh', args: ' --option=100', env: { OK: '1', 'BAD-NAME': 'x' } },
              amiga: { executable: 'x' }
            }
          }
        ]
      },
      base
    )
    expect(m.builds[0].args).toEqual(['--super', 'two words'])
    expect(m.builds[0].launch).toEqual({
      macos: { requires: [['wine', 'whisky']], runner: 'direct', executable: 'wine/run.sh', args: ['--option=100'], env: { OK: '1' } }
    })
  })
})
