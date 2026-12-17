import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { STANDARD_GENRES } from '../../../../shared/genres'
import { matchLanguage, resolveLanguage, UI_LANGUAGES } from '../../../../shared/languages'
import { DICTS } from '..'
import { en } from '../en'

const SRC = fileURLToPath(new URL('../../', import.meta.url))
const PLUGIN_STRINGS = ['../../../../shared/builtin-plugins.ts', '../../../../main/plugins/wine.ts', '../../../../main/plugins/retroarch.ts', '../../../../shared/retroarch.ts', '../../../../main/plugins/metadata.ts', '../../../../main/backend/disk.ts', '../../../../shared/genres.ts'].map((p) => fileURLToPath(new URL(p, import.meta.url)))

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return f === 'i18n' ? [] : sources(p)
    return /\.tsx?$/.test(f) ? [p] : []
  })
}

/** String literals passed to t(…), including both branches of a ternary. */
function usedKeys(): Set<string> {
  const keys = new Set<string>()
  for (const file of sources(SRC)) {
    const code = readFileSync(file, 'utf8')
    for (const call of code.matchAll(/\bt\(((?:[^()]|\([^()]*\))*)\)/g)) {
      const firstArg = call[1].split(/,\s*\{/)[0]
      for (const m of firstArg.matchAll(/'((?:[^'\\]|\\.)+)'/g)) keys.add(m[1])
    }
  }
  return keys
}

describe('translations', () => {
  const used = usedKeys()

  // English keys are their own text; every other language must translate each key.
  const translated = UI_LANGUAGES.filter((l) => l !== 'en')

  it.each(translated)('has a %s string for every key used in the UI', (lang) => {
    expect([...used].filter((k) => !(k in DICTS[lang]))).toEqual([])
  })

  it.each(translated)('translates every standard genre into %s', (lang) => {
    expect(STANDARD_GENRES.map((g) => g.label).filter((k) => !(k in DICTS[lang]))).toEqual([])
  })

  it.each(translated)('has no %s strings that the UI no longer uses', (lang) => {
    // Built-in plugins' option titles and status messages are translated by the UI too.
    const all = [...sources(SRC), ...PLUGIN_STRINGS]
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n')
    expect(Object.keys(DICTS[lang]).filter((k) => !all.includes(`'${k}'`))).toEqual([])
  })

  it.each(translated)('keeps the same placeholders in %s as in English', (lang) => {
    const vars = (s: unknown) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    const mismatched = Object.entries(DICTS[lang]).filter(([k, v]) => [...new Set(vars(v))].join() !== [...new Set(vars(en[k] ?? k))].join())
    expect(mismatched).toEqual([])
  })

  it.each(translated)('gives %s plural tables the "other" form', (lang) => {
    const broken = Object.entries(DICTS[lang]).filter(([, v]) => typeof v !== 'string' && typeof v.other !== 'string')
    expect(broken).toEqual([])
  })

  it('fills placeholders and picks plural forms', async () => {
    vi.stubGlobal('document', { documentElement: {} })
    const { setLanguage, t } = await import('..')
    setLanguage('ru')
    expect(t('{count} games', { count: 1 })).toBe('1 игра')
    expect(t('{count} games', { count: 3 })).toBe('3 игры')
    expect(t('{count} games', { count: 11 })).toBe('11 игр')
    expect(t('Installed#status')).toBe('Установлена')
    setLanguage('en')
    expect(t('{count} games', { count: 1 })).toBe('1 game')
    expect(t('Installed#status')).toBe('Installed')
    expect(t('Install «{title}»', { title: 'X' })).toBe('Install «X»')
    setLanguage('de')
    expect(t('{count} games', { count: 1 })).toBe('1 Spiel')
    setLanguage('ja')
    expect(t('Settings')).toBe('設定')
    vi.unstubAllGlobals()
  })
})

describe('language choice', () => {
  it('follows the first supported system language', () => {
    expect(matchLanguage(['de-AT', 'en-US'])).toBe('de')
    expect(matchLanguage(['pt-BR', 'fr-CA'])).toBe('fr')
    expect(matchLanguage(['zh-Hans-CN'])).toBe('zh')
    expect(matchLanguage(['ko_KR'])).toBe('ko')
  })

  it('falls back to English for an unsupported system language', () => {
    expect(matchLanguage(['pt-BR', 'pl'])).toBe('en')
    expect(matchLanguage([])).toBe('en')
  })

  it('keeps a language picked in settings', () => {
    expect(resolveLanguage('vi', ['ru-RU'])).toBe('vi')
    expect(resolveLanguage('system', ['ru-RU'])).toBe('ru')
    expect(resolveLanguage(undefined, ['it-IT'])).toBe('it')
  })
})
