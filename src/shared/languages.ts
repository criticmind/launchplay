/** UI languages LaunchPlay ships translations for. English is the fallback. */
export const UI_LANGUAGES = ['en', 'ru', 'es', 'de', 'it', 'fr', 'ja', 'ko', 'zh', 'vi'] as const

export type UiLanguage = (typeof UI_LANGUAGES)[number]

/** Stored in settings.json: a fixed language, or 'system' to follow the OS. */
export type LanguagePreference = 'system' | UiLanguage

/** Each language's own name, shown in the language picker. */
export const LANGUAGE_NAMES: Record<UiLanguage, string> = {
  en: 'English',
  ru: 'Русский',
  es: 'Español',
  de: 'Deutsch',
  it: 'Italiano',
  fr: 'Français',
  ja: '日本語',
  ko: '한국어',
  zh: '简体中文',
  vi: 'Tiếng Việt'
}

export function isUiLanguage(v: unknown): v is UiLanguage {
  return typeof v === 'string' && (UI_LANGUAGES as readonly string[]).includes(v)
}

/**
 * The first supported language among the user's preferred locales ("de-AT", "pt_BR", "zh-Hant"…),
 * matched by the base language; English when none is supported.
 */
export function matchLanguage(locales: readonly string[]): UiLanguage {
  for (const locale of locales) {
    const base = locale.toLowerCase().split(/[-_]/)[0]
    if (isUiLanguage(base)) return base
  }
  return 'en'
}

/** The language to show for a stored preference. */
export function resolveLanguage(pref: LanguagePreference | undefined, systemLocales: readonly string[]): UiLanguage {
  return pref && pref !== 'system' && isUiLanguage(pref) ? pref : matchLanguage(systemLocales)
}
