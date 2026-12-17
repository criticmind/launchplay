import { normalizeGenres, standardGenre, STANDARD_GENRES, toGenreId } from '../../shared/genres'
import { DICTS, t } from './i18n'

/*
 * Genres in the UI: standard genres are stored as English slugs and shown in the UI language,
 * custom genres are shown as written. See shared/genres.ts.
 */

/** Translated names of standard genres in every UI language, lowercased -> slug. */
let translated: Map<string, string> | undefined
function byTranslatedName(name: string): string | undefined {
  if (!translated) {
    translated = new Map()
    for (const dict of Object.values(DICTS))
      for (const g of STANDARD_GENRES) {
        const v = dict[g.label]
        if (typeof v === 'string') translated.set(v.toLowerCase(), g.id)
      }
  }
  return translated.get(name.toLowerCase())
}

/**
 * Stored form of a genre the user typed or a source sent: a standard genre written in English,
 * as an alias or in any UI language ("Экшен", "アクション") becomes its slug.
 */
export function genreId(name: string): string {
  return toGenreId(name, byTranslatedName)
}

/** Stored form of a list of genres, duplicates merged. */
export function genreIds(names: readonly string[] | undefined): string[] {
  return normalizeGenres(names ?? [], byTranslatedName)
}

/** How a stored genre is shown: a standard one translated, a custom one as written. */
export function genreLabel(genre: string): string {
  const std = standardGenre(genreId(genre))
  return std ? t(std.label) : genre
}

/** Genres joined for a card or a header line. */
export function genreList(genres: readonly string[] | undefined, sep = ' · '): string {
  return genreIds(genres).map(genreLabel).join(sep)
}
