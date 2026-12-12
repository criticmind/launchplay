import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../en'
import { ru } from '../ru'

const SRC = fileURLToPath(new URL('../../', import.meta.url))
const PLUGIN_STRINGS = ['../../../../shared/builtin-plugins.ts', '../../../../main/plugins/wine.ts', '../../../../main/plugins/retroarch.ts', '../../../../shared/retroarch.ts', '../../../../main/plugins/metadata.ts', '../../../../main/backend/disk.ts'].map((p) => fileURLToPath(new URL(p, import.meta.url)))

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

  it('has a Russian string for every key used in the UI', () => {
    expect([...used].filter((k) => !(k in ru))).toEqual([])
  })

  it('has no Russian strings that the UI no longer uses', () => {
    // Built-in plugins' option titles and status messages are translated by the UI too.
    const all = [...sources(SRC), ...PLUGIN_STRINGS]
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n')
    expect(Object.keys(ru).filter((k) => !all.includes(`'${k}'`))).toEqual([])
  })

  it('keeps the same placeholders in both languages', () => {
    const vars = (s: unknown) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    const mismatched = Object.entries(ru).filter(([k, v]) => [...new Set(vars(v))].join() !== [...new Set(vars(en[k] ?? k))].join())
    expect(mismatched).toEqual([])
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
    vi.unstubAllGlobals()
  })
})
