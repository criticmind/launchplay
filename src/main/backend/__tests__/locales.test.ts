import { describe, expect, it } from 'vitest'
import { localizedTitle, localizeManifest, pickLocale } from '../../../shared/locales'

import { gitHubFileUrl, parseCatalog, parseManifest } from '../schema'
import { absoluteLinks, loadDescriptions } from '../texts'
import type { Fetcher } from '../net'

const base = { id: 'g', title: 'Ashen Crown', media: { poster: 'p.jpg' } }

describe('pickLocale', () => {
  it('prefers the same locale, then the base language', () => {
    expect(pickLocale(['ru', 'pt-BR', 'zh-Hant'], 'ru')).toBe('ru')
    expect(pickLocale(['pt-BR', 'pt'], 'pt-br')).toBe('pt-BR')
    expect(pickLocale(['pt-BR', 'pt'], 'pt-PT')).toBe('pt')
    expect(pickLocale(['zh-Hant'], 'zh')).toBe('zh-Hant')
    expect(pickLocale(['ru'], 'de')).toBeUndefined()
  })
})

describe('manifest locales', () => {
  it('parses texts by locale and resolves description files', () => {
    const m = parseManifest(
      {
        ...base,
        descriptionFile: 'README.md',
        locales: {
          ru: { title: 'Пепельная корона', descriptionFile: 'docs/description.ru.md' },
          pt_BR: { tagline: 'Uma coroa' },
          'not a locale': { title: 'x' },
          de: {}
        }
      },
      'https://x.dev/games/ashen/meta.json'
    )
    expect(m.descriptionFile).toBe('https://x.dev/games/ashen/README.md')
    expect(m.locales).toEqual({
      ru: { title: 'Пепельная корона', descriptionFile: 'https://x.dev/games/ashen/docs/description.ru.md' },
      'pt-BR': { tagline: 'Uma coroa' }
    })
  })

  it('shows the texts of the UI language, field by field', () => {
    const m = parseManifest({ ...base, tagline: 'A crown', description: 'Default', locales: { ru: { title: 'Корона' } } }, 'https://x.dev/m.json')
    const ru = localizeManifest(m, 'ru')
    expect([ru.title, ru.tagline, ru.description]).toEqual(['Корона', 'A crown', 'Default'])
    expect(localizeManifest(m, 'de')).toBe(m)
  })

  it('reads description files into the manifest; a missing one keeps the inline text', async () => {
    const files: Record<string, string> = {
      'https://x.dev/g/README.md': '# Ashen Crown\n\nSee [the wiki](wiki/index.md) and [site](https://a.dev).',
      'https://x.dev/g/ru.md': 'Описание'
    }
    const fetcher: Fetcher = async (url) => (url in files ? new Response(files[url]) : new Response('', { status: 404 }))
    const m = parseManifest(
      { ...base, description: 'Inline', descriptionFile: 'README.md', locales: { ru: { descriptionFile: 'ru.md' }, de: { description: 'Text', descriptionFile: 'de.md' } } },
      'https://x.dev/g/meta.json'
    )
    const { manifest, files: hashes } = await loadDescriptions(fetcher, m)
    expect(manifest.description).toBe('# Ashen Crown\n\nSee [the wiki](https://x.dev/g/wiki/index.md) and [site](https://a.dev).')
    expect(manifest.locales?.ru.description).toBe('Описание')
    expect(manifest.locales?.de.description).toBe('Text')
    expect(Object.keys(hashes).sort()).toEqual(['https://x.dev/g/README.md', 'https://x.dev/g/ru.md'])
    expect(m.description).toBe('Inline')
  })

  it('keeps anchors, absolute and file links as written', () => {
    expect(absoluteLinks('[a](#x) [b](mailto:a@b.c) [c](../c.md)', 'https://x.dev/g/README.md')).toBe('[a](#x) [b](mailto:a@b.c) [c](https://x.dev/c.md)')
    expect(absoluteLinks('[c](c.md)', 'file:///games/README.md')).toBe('[c](c.md)')
  })
})

describe('catalog entries', () => {
  it('take localized titles from titles or locales', () => {
    const c = parseCatalog(
      { games: [{ id: 'a', manifest: 'a.json', title: 'Ashen', titles: { ru: 'Пепел' }, locales: { de: { title: 'Asche' } } }] },
      'https://x.dev/catalog.json'
    )
    expect(c.games[0].titles).toEqual({ de: 'Asche', ru: 'Пепел' })
    expect(localizedTitle(c.games[0], 'ru')).toBe('Пепел')
    expect(localizedTitle(c.games[0], 'ja')).toBe('Ashen')
  })

  it('link manifests in GitHub repositories and on other servers', () => {
    const c = parseCatalog(
      {
        games: [
          { id: 'a', manifest: 'https://github.com/someone/game/blob/main/launchplay/meta.yaml' },
          { id: 'b', manifest: 'github:someone/game/meta.toml@v2' },
          { id: 'c', github: 'someone/game/launchplay/meta.json' },
          { id: 'd', github: 'someone/game/launchplay@v1' },
          { id: 'e', folder: 'https://github.com/someone/game/tree/main/launchplay' },
          { id: 'f', manifest: 'https://cdn.example.com/games/f.json' },
          { id: 'g', manifest: '../other/meta.json' }
        ]
      },
      'https://x.dev/cat/catalog.json'
    )
    const refs = c.games.map((g) => g.ref)
    expect(refs[0]).toEqual({ kind: 'manifest', url: 'https://raw.githubusercontent.com/someone/game/main/launchplay/meta.yaml' })
    expect(refs[1]).toEqual({ kind: 'manifest', url: 'https://raw.githubusercontent.com/someone/game/v2/meta.toml' })
    expect(refs[2]).toEqual({ kind: 'manifest', url: 'https://raw.githubusercontent.com/someone/game/HEAD/launchplay/meta.json' })
    expect(refs[3]).toMatchObject({ kind: 'github', url: 'https://raw.githubusercontent.com/someone/game/v1/launchplay/' })
    expect(refs[4]).toMatchObject({ kind: 'github', url: 'https://raw.githubusercontent.com/someone/game/main/launchplay/' })
    expect(refs[5]).toEqual({ kind: 'manifest', url: 'https://cdn.example.com/games/f.json' })
    expect(refs[6]).toEqual({ kind: 'manifest', url: 'https://x.dev/other/meta.json' })
  })

  it('gitHubFileUrl ignores folders', () => {
    expect(gitHubFileUrl('github:someone/game')).toBeUndefined()
    expect(gitHubFileUrl('https://github.com/someone/game/tree/main/x')).toBeUndefined()
  })
})

