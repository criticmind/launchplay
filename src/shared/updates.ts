/**
 * Updates of LaunchPlay itself from GitHub Releases (docs/updates.md).
 * Pure helpers shared by the main-process updater, the mock backend and tests.
 */

/** A file attached to a release. */
export interface ReleaseAsset {
  name: string
  /** Public download link (browser_download_url). */
  url: string
  /** GitHub API link of the asset; downloads with a token (private repositories). */
  apiUrl?: string
  size: number
}

/** A published release that is newer than the running version. */
export interface ReleaseInfo {
  /** Version without the leading "v", e.g. "0.2.0" or "0.3.0-beta.1". */
  version: string
  tag: string
  name: string
  /** Release notes in Markdown, as written on GitHub. */
  notes: string
  publishedAt: string
  /** Release page on GitHub. */
  url: string
  prerelease: boolean
  assets: ReleaseAsset[]
}

/** Why LaunchPlay cannot replace itself and the user has to download the update. */
export type ManualReason =
  /** Running from source (npm run dev): there is nothing to replace. */
  | 'dev'
  /** No installer for this system in the release, or a package format we do not update (tar.gz). */
  | 'no-asset'
  /** The app folder is read-only (e.g. macOS runs it from the Downloads quarantine). */
  | 'not-writable'

export type UpdateInstall = { mode: 'auto'; asset: ReleaseAsset } | { mode: 'manual'; reason: ManualReason }

export type UpdatePhase =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'downloading'; progress: number; receivedBytes: number; totalBytes: number }
  /** Checking the download, unpacking it and restarting the app. */
  | { kind: 'installing' }
  /** `during` tells a failed check (status kept from the last good one) from a failed install. */
  | { kind: 'error'; message: string; during: 'check' | 'install' }

export interface UpdateStatus {
  currentVersion: string
  /** The newest release above the running version; null when up to date or not checked yet. */
  latest: ReleaseInfo | null
  /** How `latest` gets installed on this machine. */
  install: UpdateInstall | null
  phase: UpdatePhase
  lastCheckedAt: string | null
}

/* ───────────── Versions ───────────── */

interface Version {
  core: [number, number, number]
  pre: (string | number)[]
}

export function parseVersion(text: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text.trim())
  if (!m) return null
  return {
    core: [Number(m[1]), Number(m[2]), Number(m[3])],
    pre: m[4] ? m[4].split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : []
  }
}

/** Semantic version order: negative when a < b. Unparsable versions sort first. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return x ? 1 : y ? -1 : 0
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i]
  // 1.0.0-beta < 1.0.0
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    if (p === q) continue
    if (typeof p === 'number' && typeof q === 'number') return p - q
    if (typeof p === 'number') return -1
    if (typeof q === 'number') return 1
    return p < q ? -1 : 1
  }
  return 0
}

/* ───────────── GitHub releases ───────────── */

/** The fields of a GitHub "release" object that LaunchPlay reads. */
export interface GitHubRelease {
  tag_name: string
  name?: string | null
  body?: string | null
  draft?: boolean
  prerelease?: boolean
  published_at?: string | null
  html_url: string
  assets?: { name: string; size: number; browser_download_url: string; url?: string }[]
}

export function toReleaseInfo(r: GitHubRelease): ReleaseInfo | null {
  if (!parseVersion(r.tag_name)) return null
  const version = r.tag_name.replace(/^v/, '')
  return {
    version,
    tag: r.tag_name,
    name: r.name?.trim() || `LaunchPlay ${version}`,
    notes: r.body ?? '',
    publishedAt: r.published_at ?? '',
    url: r.html_url,
    prerelease: Boolean(r.prerelease),
    assets: (r.assets ?? []).map((a) => ({ name: a.name, url: a.browser_download_url, apiUrl: a.url, size: a.size }))
  }
}

/**
 * The newest release above `current`. Drafts are skipped; pre-releases only count when asked for,
 * or when the running version is itself a pre-release (testers stay on the beta track).
 */
export function pickLatestRelease(releases: GitHubRelease[], current: string, opts: { prerelease: boolean }): ReleaseInfo | null {
  const withBeta = opts.prerelease || (parseVersion(current)?.pre.length ?? 0) > 0
  let best: ReleaseInfo | null = null
  for (const r of releases) {
    if (r.draft || (r.prerelease && !withBeta)) continue
    const info = toReleaseInfo(r)
    if (!info || compareVersions(info.version, current) <= 0) continue
    if (!best || compareVersions(info.version, best.version) > 0) best = info
  }
  return best
}

/**
 * The installer LaunchPlay can apply by itself on this system (names from electron-builder.yml):
 * macOS: the .zip of the app (universal or this arch), Windows: the NSIS setup, Linux: the AppImage.
 */
export function pickUpdateAsset(assets: ReleaseAsset[], platform: string, arch: string): ReleaseAsset | null {
  const find = (re: RegExp) => assets.find((a) => re.test(a.name)) ?? null
  if (platform === 'darwin') {
    return find(new RegExp(`-macos-${arch}\\.zip$`, 'i')) ?? find(/-macos-universal\.zip$/i)
  }
  if (platform === 'win32') return find(/-windows-setup\.exe$/i)
  if (platform === 'linux') {
    const names: Record<string, string[]> = { x64: ['x86_64', 'x64', 'amd64'], arm64: ['arm64', 'aarch64'] }
    for (const n of names[arch] ?? [arch]) {
      const a = find(new RegExp(`-linux-${n}\\.AppImage$`, 'i'))
      if (a) return a
    }
    return null
  }
  return null
}

/** Name of the checksum file the release workflow attaches (sha256sum format). */
export const CHECKSUMS_ASSET = 'SHA256SUMS.txt'

/** `sha256sum` output: file name → lowercase hex digest. */
export function parseChecksums(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line)
    if (m) out.set(m[2], m[1].toLowerCase())
  }
  return out
}

/** Hours between automatic checks. */
export const UPDATE_CHECK_INTERVAL_HOURS = 6

/** Repository whose releases LaunchPlay updates from; LAUNCHPLAY_UPDATE_REPO overrides it (forks, tests). */
export const UPDATE_REPO = 'criticmind/launchplay'
