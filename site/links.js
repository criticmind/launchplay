// Shared by the LaunchPlay web pages. Keep in step with src/shared/deeplink.ts.
export const SCHEME = 'launchplay'
export const OPEN_PAGE_URL = 'https://criticmind.github.io/launchplay/open/'
export const INSTALL_URL = 'https://github.com/criticmind/launchplay/releases/latest'
export const BADGE_BASE = 'https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/'

/** A link that may come from a web page: http(s), github: or owner/repo; never a local path. */
export function isRemoteLink(link) {
  const s = (link || '').trim()
  if (!s || s.length > 2048 || [...s].some((c) => c.charCodeAt(0) < 32)) return false
  if (/^(\/|~|\\|\.|[a-zA-Z]:[\\/])/.test(s)) return false
  const m = s.match(/^([a-z][a-z0-9+.-]*):/i)
  if (!m) return true
  const scheme = m[1].toLowerCase()
  if (scheme === 'github') return true
  if (scheme !== 'http' && scheme !== 'https') return false
  try {
    return Boolean(new URL(s).hostname)
  } catch {
    return false
  }
}

export const deepLinkFor = (link) => `${SCHEME}://open?url=${encodeURIComponent(link.trim())}`
// `/`, `:` and `@` stay readable: they mean nothing special in a query value.
export const openPageFor = (link) =>
  `${OPEN_PAGE_URL}?url=${encodeURIComponent(link.trim()).replace(/%2F/gi, '/').replace(/%3A/gi, ':').replace(/%40/gi, '@')}`
