import type { GameBuild, GameManifest, SecurityClaim } from './types'

/**
 * Security scan claims come from catalogs (and manifest authors). LaunchPlay does not
 * scan anything itself: it only summarizes what was claimed, and the UI says so.
 */

export type SecurityLevel = 'clean' | 'warning' | 'malicious' | 'unmatched'

export interface ClaimView extends SecurityClaim {
  /** False when the claim names a file hash that none of the builds has. */
  applies: boolean
}

export interface SecuritySummary {
  /**
   * The worst result among the claims that apply; "unmatched" when every claim names
   * a file that is not one of the game's builds (e.g. an older version was scanned).
   */
  level: SecurityLevel
  claims: ClaimView[]
}

const RANK = { clean: 0, warning: 1, malicious: 2 } as const

/**
 * Summarizes claims. With `buildHashes`, a claim with a sha256 applies only when a build has that
 * hash; without them (the builds are not known yet) every claim applies.
 */
export function summarizeSecurity(claims: SecurityClaim[] | undefined, buildHashes?: string[]): SecuritySummary | null {
  if (!claims?.length) return null
  const hashes = buildHashes ? new Set(buildHashes.map((h) => h.toLowerCase())) : null
  const views = claims.map((c) => ({ ...c, applies: !c.sha256 || !hashes || hashes.has(c.sha256.toLowerCase()) }))
  const applying = views.filter((c) => c.applies)
  if (!applying.length) return { level: 'unmatched', claims: views }
  const worst = applying.reduce((a, c) => (RANK[c.result] > RANK[a.result] ? c : a))
  return { level: worst.result, claims: views }
}

/** All claims of a game: the game's own plus each build's (a build claim applies to that build). */
export function gameSecurity(m: GameManifest): SecuritySummary | null {
  const buildClaims = m.builds.flatMap((b) => (b.security ?? []).map((c) => (c.sha256 || !b.sha256 ? c : { ...c, sha256: b.sha256 })))
  return summarizeSecurity([...(m.security ?? []), ...buildClaims], hashesOf(m.builds))
}

export function hashesOf(builds: GameBuild[]): string[] {
  return builds.map((b) => b.sha256).filter((h): h is string => !!h)
}
