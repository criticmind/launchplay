import { describe, expect, it } from 'vitest'
import { applyMetadata, availableFields, expandTemplate, metadataSlug, parseMetadataResponse, parseSources, rankCandidates, type MetadataCandidate } from '../metadata'
import type { GameManifest } from '../types'

const base = 'https://meta.example.com/api/search?q=x'

describe('source templates', () => {
  it('fills and encodes the placeholders', () => {
    expect(expandTemplate('https://x/s?q={{query}}&t={{ game_name }}&id={{game_id}}', { query: 'Half Life & Co', gameName: 'HL', gameId: 'local.hl' })).toBe(
      'https://x/s?q=Half%20Life%20%26%20Co&t=HL&id=local.hl'
    )
    expect(expandTemplate('https://x/{{slug}}.json?n={{game_name}}', { query: 'Hollow Pines!' })).toBe('https://x/hollow-pines.json?n=Hollow%20Pines!')
    expect(expandTemplate('https://x/{{unknown}}', { query: 'a' })).toBe('https://x/{{unknown}}')
  })

  it('makes slugs out of any script', () => {
    expect(metadataSlug("Assassin’s Creed: Valhalla")).toBe('assassins-creed-valhalla')
    expect(metadataSlug('Ведьмак 3')).toBe('ведьмак-3')
    expect(metadataSlug('Pokémon')).toBe('pokemon')
  })

  it('reads the sources option: one per line, comments and duplicates skipped', () => {
    expect(parseSources(['https://a/{{query}}', '  ', '# https://off/{{query}}', 'https://a/{{query}}', 'https://b/{{slug}}.json'])).toEqual([
      'https://a/{{query}}',
      'https://b/{{slug}}.json'
    ])
    expect(parseSources(undefined)).toEqual([])
  })
})

describe('parseMetadataResponse', () => {
  it('reads the full format and resolves relative links', () => {
    const r = parseMetadataResponse(
      {
        schema: 'launchplay.metadata/v1',
        provider: { name: 'Meta DB', homepage: '/' },
        results: [
          {
            id: 42,
            title: ' Hollow Pines ',
            genres: ['Horror', 'Horror', ''],
            categories: ['Adventure'],
            releaseDate: '2024-10-31',
            players: { max: 2 },
            media: {
              poster: '/img/poster.jpg',
              screenshots: ['https://cdn/s1.jpg', 'javascript:alert(1)', 5],
              videos: ['https://cdn/t.mp4', { url: 'https://cdn/t2.mp4', title: 'Gameplay', thumbnail: 't2.jpg' }],
              accentColor: 'url(evil)'
            },
            score: 3
          },
          { description: 'no title' },
          'junk'
        ]
      },
      base
    )
    expect(r.provider).toEqual({ name: 'Meta DB', homepage: 'https://meta.example.com/' })
    expect(r.results).toHaveLength(1)
    expect(r.results[0]).toEqual({
      id: '42',
      title: 'Hollow Pines',
      releaseDate: '2024-10-31',
      genres: ['Horror', 'Adventure'],
      players: { min: 1, max: 2 },
      media: {
        poster: 'https://meta.example.com/img/poster.jpg',
        screenshots: ['https://cdn/s1.jpg'],
        videos: [
          { title: 'Hollow Pines', url: 'https://cdn/t.mp4' },
          { title: 'Gameplay', url: 'https://cdn/t2.mp4', thumbnail: 'https://meta.example.com/api/t2.jpg' }
        ]
      },
      score: 1
    })
  })

  it('accepts a bare array and a single result object', () => {
    expect(parseMetadataResponse([{ title: 'A' }, { name: 'B' }], base).results.map((r) => r.title)).toEqual(['A', 'B'])
    expect(parseMetadataResponse({ title: 'Solo', description: 'One game per file' }, base).results).toEqual([{ title: 'Solo', description: 'One game per file' }])
  })

  it('rejects other documents', () => {
    expect(() => parseMetadataResponse({ schema: 'launchplay.catalog/v1', games: [] }, base)).toThrow(/Unsupported schema/)
    expect(() => parseMetadataResponse({ foo: 1 }, base)).toThrow(/Not a metadata document/)
    expect(() => parseMetadataResponse('x', base)).toThrow(/Not a metadata document/)
  })
})

describe('applyMetadata', () => {
  const manifest: GameManifest = {
    schema: 'launchplay.game/v1',
    id: 'local.pines',
    title: 'pines',
    description: '',
    developer: 'Me',
    genres: ['Action'],
    media: { poster: 'lp-media://local/p.svg', hero: 'lp-media://local/h.svg', screenshots: [] },
    builds: [{ platform: 'linux', version: '1', url: 'file:///g', sizeBytes: 0, executable: 'g' }]
  }
  const result = {
    title: 'Hollow Pines',
    description: 'A quiet horror story',
    genres: ['Horror'],
    media: { poster: 'https://x/p.jpg', screenshots: ['https://x/s.jpg'] }
  }

  it('takes only the chosen parts and keeps what the result lacks', () => {
    const info = applyMetadata(manifest, result, ['info'])
    expect(info).toMatchObject({ title: 'Hollow Pines', description: 'A quiet horror story', developer: 'Me', genres: ['Action'] })
    expect(info.media.poster).toBe(manifest.media.poster)
    const all = applyMetadata(manifest, result, ['info', 'genres', 'images', 'videos'])
    // No hero in the result: the first screenshot becomes the backdrop.
    expect(all.media).toMatchObject({ poster: 'https://x/p.jpg', hero: 'https://x/s.jpg', screenshots: ['https://x/s.jpg'] })
    expect(all.genres).toEqual(['Horror'])
    expect(all.builds).toEqual(manifest.builds)
    expect(manifest.title).toBe('pines')
  })

  it('lists the parts a result can fill', () => {
    expect(availableFields(result)).toEqual(['info', 'genres', 'images'])
    expect(availableFields({ title: 'Bare' })).toEqual(['info'])
  })
})

describe('rankCandidates', () => {
  const c = (title: string, template: string, score?: number): MetadataCandidate => ({ title, score, source: { template, name: template, requestUrl: template } })
  it('puts exact title matches first, then by score, then source order', () => {
    const ranked = rankCandidates([[c('Pines II', 'a'), c('Hollow Pines', 'a')], [c('Pines Remastered', 'b', 0.9)]], 'hollow pines')
    expect(ranked.map((x) => x.title)).toEqual(['Hollow Pines', 'Pines Remastered', 'Pines II'])
  })
})
