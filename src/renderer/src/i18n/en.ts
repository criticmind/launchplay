import type { Dict } from '.'

/** English needs entries only for plurals; every other key is its own English text. */
export const en: Dict = {
  '{count} games': { one: '{count} game', other: '{count} games' },
  '{count} files': { one: '{count} file', other: '{count} files' },
  '{count} catalogs': { one: '{count} catalog', other: '{count} catalogs' }
}
