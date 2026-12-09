import { pickBuild } from '../../shared/builds'
import type { GameBuild, LibraryGame, Platform } from '../../shared/types'

/** OS the UI runs on, from the user agent (works in Electron and in the browser mock). */
export const hostPlatform: Platform = /Windows/i.test(navigator.userAgent) ? 'windows' : /Mac/i.test(navigator.userAgent) ? 'macos' : 'linux'

/** The build that installs on this machine: the backend's choice (run plan), else the one for this OS. */
export function buildOf(g: LibraryGame): GameBuild | undefined {
  if (g.run) return g.run.ok ? g.run.build : undefined
  return pickBuild(g.manifest, hostPlatform)
}
