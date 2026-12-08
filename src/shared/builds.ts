import type { GameBuild, GameManifest, Platform } from './types'

/** Maps a Node.js platform (or a browser user agent) to a manifest platform. */
export function toPlatform(p: string): Platform {
  const s = p.toLowerCase()
  if (s.startsWith('win')) return 'windows'
  if (s.startsWith('darwin') || s.includes('mac')) return 'macos'
  return 'linux'
}

/**
 * Picks the build for the given platform, preferring an exact arch match,
 * then a universal build, then any build for that platform.
 */
export function pickBuild(manifest: Pick<GameManifest, 'builds'>, platform: Platform, arch?: string): GameBuild | undefined {
  const own = manifest.builds.filter((b) => b.platform === platform)
  return own.find((b) => b.arch === arch) ?? own.find((b) => b.arch === 'universal' || !b.arch) ?? own[0]
}
