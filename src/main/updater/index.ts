import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import type { UpdaterApi } from '../../shared/api'
import type { AppSettings } from '../../shared/types'
import {
  CHECKSUMS_ASSET,
  parseChecksums,
  pickLatestRelease,
  pickUpdateAsset,
  UPDATE_CHECK_INTERVAL_HOURS,
  type GitHubRelease,
  type ReleaseAsset,
  type UpdateInstall,
  type UpdatePhase,
  type UpdateStatus
} from '../../shared/updates'
import { download, type Fetcher } from '../backend/net'
import { applyUpdate, detectInstallTarget, downloadPath, type ApplyHost, type InstallTarget, type TargetInput } from './apply'

export interface UpdaterOptions extends TargetInput {
  /** owner/name of the GitHub repository with the releases. */
  repo: string
  /** Optional GitHub token, needed only while the repository is private. */
  token?: string
  currentVersion: string
  arch: string
  fetch: Fetcher
  settings(): Promise<AppSettings['updates']>
  /** Every status change (progress included). */
  onChange(status: UpdateStatus): void
  host: ApplyHost
  /** Replaces the real install step in tests. */
  apply?: (target: InstallTarget, file: string, host: ApplyHost) => Promise<void>
  /** First automatic check after start, ms. Default 10 s. */
  firstCheckDelayMs?: number
}

export type Updater = UpdaterApi & {
  /** Starts automatic checks (if the settings allow them). */
  start(): void
  stop(): void
}

/** A download with no data for this long is given up. */
const STALL_MS = 60_000

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

export function createUpdater(opts: UpdaterOptions): Updater {
  let status: UpdateStatus = { currentVersion: opts.currentVersion, latest: null, install: null, phase: { kind: 'idle' }, lastCheckedAt: null }
  let target: InstallTarget | null = null
  let checking: Promise<UpdateStatus> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastProgressAt = 0

  const set = (patch: Partial<UpdateStatus>) => {
    status = { ...status, ...patch }
    opts.onChange(structuredClone(status))
  }
  const setPhase = (phase: UpdatePhase) => set({ phase })
  const busy = () => status.phase.kind === 'downloading' || status.phase.kind === 'installing'

  const headers = (accept = 'application/vnd.github+json'): Record<string, string> => ({
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'LaunchPlay',
    ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {})
  })

  /** Asset download: the public link, or the API link when a token is needed (private repositories). */
  const assetRequest = (a: ReleaseAsset) =>
    opts.token && a.apiUrl ? { url: a.apiUrl, headers: headers('application/octet-stream') } : { url: a.url, headers: { 'User-Agent': 'LaunchPlay' } }

  async function fetchReleases(): Promise<GitHubRelease[]> {
    const url = `https://api.github.com/repos/${opts.repo}/releases?per_page=30`
    const res = await opts.fetch(url, { headers: headers(), signal: AbortSignal.timeout(30_000) })
    if (res.status === 404) throw new Error(`No releases found at github.com/${opts.repo}`)
    if (res.status === 403 || res.status === 429) throw new Error('GitHub limits requests right now, try again later')
    if (!res.ok) throw new Error(`GitHub answered ${res.status} ${res.statusText}`)
    const body = (await res.json()) as unknown
    if (!Array.isArray(body)) throw new Error('Unexpected answer from GitHub')
    return body as GitHubRelease[]
  }

  async function installMode(assets: ReleaseAsset[]): Promise<UpdateInstall> {
    target ??= await detectInstallTarget(opts)
    if (target.kind === 'manual') return { mode: 'manual', reason: target.reason }
    const asset = pickUpdateAsset(assets, opts.platform, opts.arch)
    return asset ? { mode: 'auto', asset } : { mode: 'manual', reason: 'no-asset' }
  }

  async function check(): Promise<UpdateStatus> {
    if (busy()) return structuredClone(status)
    setPhase({ kind: 'checking' })
    try {
      const { prerelease } = await opts.settings()
      const latest = pickLatestRelease(await fetchReleases(), opts.currentVersion, { prerelease })
      set({ latest, install: latest ? await installMode(latest.assets) : null, lastCheckedAt: new Date().toISOString(), phase: { kind: 'idle' } })
    } catch (e) {
      // A failed check keeps what an earlier one found.
      set({ lastCheckedAt: new Date().toISOString(), phase: { kind: 'error', message: errorText(e), during: 'check' } })
    }
    return structuredClone(status)
  }

  async function checkOnce(): Promise<UpdateStatus> {
    checking ??= check().finally(() => (checking = null))
    return checking
  }

  /** Expected SHA-256 of the asset from the release's checksum file; null when the release has none. */
  async function expectedHash(assetName: string): Promise<string | null> {
    const sums = status.latest?.assets.find((a) => a.name === CHECKSUMS_ASSET)
    if (!sums) return null
    const req = assetRequest(sums)
    const res = await opts.fetch(req.url, { headers: req.headers, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`Could not download ${CHECKSUMS_ASSET}: ${res.status}`)
    const hash = parseChecksums(await res.text()).get(assetName)
    if (!hash) throw new Error(`${CHECKSUMS_ASSET} has no checksum for ${assetName}`)
    return hash
  }

  async function install(): Promise<void> {
    if (busy()) return
    const latest = status.latest
    const mode = status.install
    if (!latest || mode?.mode !== 'auto' || !target || target.kind === 'manual') throw new Error('No update to install')
    const asset = mode.asset
    const file = downloadPath(target, opts.host.tempDir, latest.version, asset.name)
    setPhase({ kind: 'downloading', progress: 0, receivedBytes: 0, totalBytes: asset.size })
    try {
      const expected = await expectedHash(asset.name)
      const req = assetRequest(asset)
      // Installers are big: give up only when nothing arrives for a while, not after a fixed time.
      const stall = new AbortController()
      let idle: ReturnType<typeof setTimeout> | undefined
      const watch = () => {
        clearTimeout(idle)
        idle = setTimeout(() => stall.abort(new Error('The download stopped, check the connection and try again')), STALL_MS)
      }
      watch()
      await download((url, init) => opts.fetch(url, { ...init, headers: req.headers }), req.url, file, {
        signal: stall.signal,
        onProgress(received, total) {
          watch()
          const now = Date.now()
          const totalBytes = total || asset.size
          if (now - lastProgressAt < 200 && received < totalBytes) return
          lastProgressAt = now
          setPhase({ kind: 'downloading', progress: totalBytes ? Math.min(1, received / totalBytes) : 0, receivedBytes: received, totalBytes })
        }
      }).finally(() => clearTimeout(idle))
      setPhase({ kind: 'installing' })
      if (expected && (await sha256(file)) !== expected) {
        await rm(file, { force: true })
        throw new Error('The downloaded file is damaged (checksum does not match), try again')
      }
      await (opts.apply ?? applyUpdate)(target, file, opts.host)
    } catch (e) {
      setPhase({ kind: 'error', message: errorText(e), during: 'install' })
    }
  }

  async function autoCheck() {
    try {
      if ((await opts.settings()).autoCheck) await checkOnce()
    } finally {
      timer = setTimeout(autoCheck, UPDATE_CHECK_INTERVAL_HOURS * 3600_000)
    }
  }

  return {
    async getUpdateStatus() {
      return structuredClone(status)
    },
    checkForUpdates: checkOnce,
    installUpdate: install,
    start() {
      if (timer) return
      timer = setTimeout(autoCheck, opts.firstCheckDelayMs ?? 10_000)
    },
    stop() {
      if (timer) clearTimeout(timer)
      timer = null
    }
  }
}
