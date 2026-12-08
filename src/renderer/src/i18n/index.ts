import { en } from './en'
import { ru } from './ru'

/**
 * Minimal i18n. Keys are the English UI strings themselves, so the code stays readable
 * and English needs no dictionary except for plurals and contexts. `{name}` placeholders are filled
 * from `vars`. A value can be a plural table keyed by Intl.PluralRules categories; the
 * count comes from `vars.count`.
 */

export type Lang = 'en' | 'ru'
export type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }
export type Dict = Record<string, string | Plural>

const DICTS: Record<Lang, Dict> = { en, ru }
let lang: Lang = 'en'
let plurals = new Intl.PluralRules(lang)

export function setLanguage(l: Lang) {
  lang = l
  plurals = new Intl.PluralRules(l)
  document.documentElement.lang = l
}

export function language(): Lang {
  return lang
}

/** Language for a fresh install: Russian for a Russian system, English otherwise. */
export function systemLanguage(): Lang {
  return navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en'
}

/**
 * Translates `key`. A `#context` suffix tells apart keys that read the same in English
 * but not in other languages ("Installed#status" vs "Installed#filter"); it is never shown.
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  const entry = DICTS[lang][key] ?? en[key] ?? key.replace(/#.*$/, '')
  const text = typeof entry === 'string' ? entry : (entry[plurals.select(Number(vars?.count ?? 0))] ?? entry.other)
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text
}
