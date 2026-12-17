import { describe, expect, it } from 'vitest'
import { normalizeGenres, standardGenre, STANDARD_GENRES, toGenreId } from '../genres'

describe('genres', () => {
  it('reads standard genres by slug, English name or alias', () => {
    expect(toGenreId('action')).toBe('action')
    expect(toGenreId('Action')).toBe('action')
    expect(toGenreId('  Open World ')).toBe('open-world')
    expect(toGenreId('open_world')).toBe('open-world')
    expect(toGenreId('Role-playing')).toBe('rpg')
    expect(toGenreId('Card game')).toBe('card')
  })

  it('keeps custom genres as written', () => {
    expect(toGenreId('Soulslike')).toBe('Soulslike')
    expect(toGenreId('Космосим')).toBe('Космосим')
    expect(standardGenre('Soulslike')).toBeUndefined()
  })

  it('uses an extra lookup for other spellings', () => {
    expect(toGenreId('Экшен', (n) => (n === 'Экшен' ? 'action' : undefined))).toBe('action')
  })

  it('mixes standard and custom genres in one list without duplicates', () => {
    expect(normalizeGenres(['RPG', 'rpg', 'Soulslike', 'soulslike', ' ', 'Open world'])).toEqual(['rpg', 'Soulslike', 'open-world'])
  })

  it('has unique slugs that are their own stored form', () => {
    const ids = STANDARD_GENRES.map((g) => g.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(toGenreId(id)).toBe(id)
    }
  })
})
