/**
 * Links that open LaunchPlay from a web page or a README badge (docs/badges.md).
 *
 *   launchplay://open?url=<link>
 *
 * <link> is anything "Add by link" accepts from the web: a github.com repository, folder or file
 * link, `owner/repo[/path][@ref]`, `github:…`, or an http(s) link to a game manifest, a game
 * folder or a catalog. The app only opens the link's preview: nothing is added, installed or
 * run until the user presses a button.
 *
 * GitHub strips links with custom schemes from READMEs, so badges point to the https page
 * OPEN_PAGE_URL?url=<link>, which hands the link over to the app.
 */

export const DEEP_LINK_SCHEME = 'launchplay'

/**
 * The https page that hands a link over to the app (site/open in this repository, on GitHub Pages
 * under the organization's custom domain criticmind.ai).
 */
export const OPEN_PAGE_URL = 'https://criticmind.ai/launchplay/open/'

/** Where people without the app get it. */
export const INSTALL_URL = 'https://github.com/criticmind/launchplay/releases/latest'

/** Longest link accepted from outside, to keep junk out of the dialog. */
const MAX_LINK = 2048
/** A library share carries the whole list of games in the link. */
const MAX_SHARE_LINK = 256 * 1024

/** The deep link that opens `link` in the app. */
export function deepLinkFor(link: string): string {
  return `${DEEP_LINK_SCHEME}://open?url=${encodeURIComponent(link.trim())}`
}

/** The https link for a badge: the page that opens `link` in the app. */
export function openPageFor(link: string): string {
  // `/`, `:` and `@` stay readable: they mean nothing special in a query value.
  return `${OPEN_PAGE_URL}?url=${encodeURIComponent(link.trim()).replace(/%2F/gi, '/').replace(/%3A/gi, ':').replace(/%40/gi, '@')}`
}

/**
 * The game or catalog link carried by a launchplay:// URL (or by the https open page), or null
 * when the URL is not one of ours or the link it carries is not allowed from outside.
 */
export function parseDeepLink(input: string): string | null {
  // A friend's library share or invite (docs/friends.md) is passed on whole: it only opens a dialog.
  const friendly = friendLink(input)
  if (friendly) return friendly
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    return null
  }
  const ours =
    u.protocol === `${DEEP_LINK_SCHEME}:` ||
    (u.protocol === 'https:' && `${u.origin}${u.pathname}`.replace(/\/?$/, '/') === OPEN_PAGE_URL)
  if (!ours) return null
  // launchplay://open?url=…, launchplay:open?url=… and launchplay://open/?url=… are the same.
  const action = (u.host || u.pathname).replace(/^\/+|\/+$/g, '').toLowerCase()
  if (u.protocol !== 'https:' && action !== 'open' && action !== 'add') return null
  const link = u.searchParams.get('url')
  return link && isRemoteLink(link) ? link.trim() : null
}

/** launchplay://share/… (a library share) or launchplay://friend/<peerId> (an invite), as given. */
function friendLink(input: string): string | null {
  const s = input.trim()
  if ([...s].some((c) => c.charCodeAt(0) < 32)) return null
  if (/^launchplay:\/\/share\/[\w-]+\/?$/i.test(s) && s.length <= MAX_SHARE_LINK) return s
  if (/^launchplay:\/\/friend\/[ybndrfg8ejkmcpqxot1uwisza345h769]{52}\/?(\?[^#]{0,300})?$/i.test(s)) return s
  return null
}

/**
 * A link that may come from a web page: http(s), github: or owner/repo. Local paths and file:
 * links are refused, so a page cannot make the app read files from the user's disk.
 */
export function isRemoteLink(link: string): boolean {
  const s = link.trim()
  if (!s || s.length > MAX_LINK || [...s].some((c) => c.charCodeAt(0) < 32)) return false
  if (/^(\/|~|\\|\.|[a-zA-Z]:[\\/])/.test(s)) return false
  const scheme = s.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase()
  if (!scheme) return true
  if (scheme === 'github') return true
  if (scheme !== 'http' && scheme !== 'https') return false
  try {
    return Boolean(new URL(s).hostname)
  } catch {
    return false
  }
}

/** A launchplay:// URL among command line arguments (Windows and Linux pass it there). */
export function deepLinkInArgs(argv: readonly string[]): string | null {
  return argv.find((a) => a.toLowerCase().startsWith(`${DEEP_LINK_SCHEME}:`)) ?? null
}
