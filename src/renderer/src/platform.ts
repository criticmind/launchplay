import { pickBuild } from '../../shared/builds'
import type { GameBuild, LibraryGame, Platform } from '../../shared/types'

/** OS the UI runs on, from the user agent (works in Electron and in the browser mock). */
export const hostPlatform: Platform = /Windows/i.test(navigator.userAgent) ? 'windows' : /Mac/i.test(navigator.userAgent) ? 'macos' : 'linux'

/** The build of a game for this OS, if the manifest has one. */
export function buildOf(g: LibraryGame): GameBuild | undefined {
  return pickBuild(g.manifest, hostPlatform)
}
