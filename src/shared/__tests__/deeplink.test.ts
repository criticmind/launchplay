import { describe, expect, it } from 'vitest'
import { deepLinkFor, deepLinkInArgs, isRemoteLink, openPageFor, parseDeepLink } from '../deeplink'

describe('deep links', () => {
  it('round-trips a link through launchplay:// and the open page', () => {
    for (const link of ['owner/repo', 'owner/repo/games/hero@v2', 'https://github.com/o/r/blob/main/meta.yaml', 'https://example.com/games/catalog.json?x=1&y=2']) {
      expect(parseDeepLink(deepLinkFor(link))).toBe(link)
      expect(parseDeepLink(openPageFor(link))).toBe(link)
    }
  })

  it('accepts the spellings browsers and OSes produce', () => {
    expect(parseDeepLink('launchplay://open/?url=owner%2Frepo')).toBe('owner/repo')
    expect(parseDeepLink('launchplay:open?url=owner/repo')).toBe('owner/repo')
    expect(parseDeepLink('LaunchPlay://Open?url=github:o/r')).toBe('github:o/r')
    expect(parseDeepLink('launchplay://add?url=owner/repo')).toBe('owner/repo')
    expect(parseDeepLink('https://criticmind.github.io/launchplay/open?url=owner/repo')).toBe('owner/repo')
  })

  it('ignores other links and actions', () => {
    expect(parseDeepLink('launchplay://install?url=owner/repo')).toBeNull()
    expect(parseDeepLink('launchplay://open')).toBeNull()
    expect(parseDeepLink('https://example.com/open/?url=owner/repo')).toBeNull()
    expect(parseDeepLink('not a url')).toBeNull()
  })

  it('refuses local files from outside', () => {
    for (const link of ['file:///etc/passwd', '/etc/hosts', '~/games', 'C:\\games', '../x', 'javascript:alert(1)', 'ftp://x/y', 'http://']) {
      expect(isRemoteLink(link)).toBe(false)
      expect(parseDeepLink(deepLinkFor(link))).toBeNull()
    }
    expect(isRemoteLink('x'.repeat(3000))).toBe(false)
  })

  it('passes friends\' shares and invites on whole', () => {
    const id = 'y'.repeat(52)
    expect(parseDeepLink('launchplay://share/abc_DEF-123')).toBe('launchplay://share/abc_DEF-123')
    expect(parseDeepLink(`launchplay://friend/${id}?name=Anna`)).toBe(`launchplay://friend/${id}?name=Anna`)
    expect(parseDeepLink('launchplay://friend/short')).toBeNull()
    expect(parseDeepLink('launchplay://share/a b')).toBeNull()
  })

  it('finds the link among command line arguments', () => {
    expect(deepLinkInArgs(['/opt/LaunchPlay', '--no-sandbox', 'launchplay://open?url=o%2Fr'])).toBe('launchplay://open?url=o%2Fr')
    expect(deepLinkInArgs(['/opt/LaunchPlay'])).toBeNull()
  })
})
