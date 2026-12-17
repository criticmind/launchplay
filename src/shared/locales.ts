import type { CatalogEntry, GameManifest, GameText } from './types'

/**
 * Game texts in several languages (docs/game-metadata.md, "Languages"). A manifest keeps its
 * default title, tagline and description at the top level and translations under `locales`,
 * keyed by BCP 47 locale ("ru", "pt-BR", "zh-Hant"). The UI shows the one that fits its language.
 */

/** "pt_BR" → "pt-br": the form locale keys are compared in. */
const norm = (locale: string) => locale.trim().replace(/_/g, '-').toLowerCase()

/** A locale key as written in manifests: letters and digits in dash-separated parts. */
export const LOCALE_KEY = /^[A-Za-z]{2,3}([-_][A-Za-z0-9]{1,8})*$/

/**
 * The key of `keys` that fits `lang` best: the same locale, then the same base language
 * ("pt-BR" for "pt", "zh" for "zh-Hant"). Undefined when none fits.
 */
export function pickLocale(keys: readonly string[], lang: string): string | undefined {
  const want = norm(lang)
  const base = want.split('-')[0]
  return keys.find((k) => norm(k) === want) ?? keys.find((k) => norm(k) === base) ?? keys.find((k) => norm(k).split('-')[0] === base)
}

/** The texts of `m` for `lang`, falling back field by field to the default ones. */
export function localizedText(m: Pick<GameManifest, 'locales'>, lang: string): GameText | undefined {
  if (!m.locales) return undefined
  const key = pickLocale(Object.keys(m.locales), lang)
  return key ? m.locales[key] : undefined
}

/** The manifest with title, tagline and description in `lang` where it has them. */
export function localizeManifest(m: GameManifest, lang: string): GameManifest {
  const t = localizedText(m, lang)
  if (!t) return m
  return {
    ...m,
    title: t.title || m.title,
    tagline: t.tagline || m.tagline,
    description: t.description || m.description
  }
}

/** A catalog entry's title in `lang`, or its default title. */
export function localizedTitle(e: Pick<CatalogEntry, 'id' | 'title' | 'titles'>, lang: string): string {
  const key = e.titles ? pickLocale(Object.keys(e.titles), lang) : undefined
  return (key && e.titles![key]) || e.title || e.id
}
