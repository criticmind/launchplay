import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import extractZip from 'extract-zip'
import type { GameBuild } from '../../shared/types'
import { download, type Fetcher } from './net'

/** Build formats the launcher can install. */
export type BuildFormat = 'zip' | 'tar' | 'file'

const TAR = /\.(tar|tgz|tar\.gz|tar\.xz|txz|tar\.bz2|tbz2?)$/i
const UNSUPPORTED = /\.(7z|rar|dmg|msi|pkg|deb|rpm)$/i

export function buildFormat(name: string): BuildFormat {
  if (/\.zip$/i.test(name)) return 'zip'
  if (TAR.test(name)) return 'tar'
  if (UNSUPPORTED.test(name)) throw new Error(`Unsupported build format: ${name}. Use .zip, .tar.gz or a single executable.`)
  return 'file'
}

/** Format to install a build with: its install method, or a guess from the file name. */
export function formatFor(build: Pick<GameBuild, 'install'>, name: string): BuildFormat {
  if (build.install === 'file') return 'file'
  const guess = buildFormat(name)
  if (build.install === 'archive' && guess === 'file') throw new Error(`Not a supported archive: ${name}. Use .zip or .tar.gz.`)
  if (build.install && build.install !== 'archive') throw new Error(`Unknown install method "${build.install}"`)
  return guess
}

export interface InstallProgress {
  /** 0..1 over download + unpack. */
  progress: number
  bytesPerSec?: number
}

/**
 * Downloads a build and unpacks it into `installDir`, replacing what was there only after
 * the new files are complete. Returns the installed size in bytes.
 */
export async function installBuild(opts: {
  fetcher: Fetcher
  build: GameBuild
  downloadsDir: string
  installDir: string
  signal?: AbortSignal
  limitBps?: number | null
  /** Check build.sha256 when the manifest has it. Default: true. */
  verify?: boolean
  onProgress?: (p: InstallProgress) => void
}): Promise<void> {
  const { build, installDir } = opts
  const name = decodeURIComponent(basename(new URL(build.url).pathname)) || 'build'
  const format = formatFor(build, name)
  const archive = join(opts.downloadsDir, `${Date.now()}-${name}`)
  const staging = `${installDir}.installing`
  let lastTick = { t: Date.now(), bytes: 0 }
  let speed: number | undefined
  try {
    await download(opts.fetcher, build.url, archive, {
      // Large builds take a while: no overall timeout, only the caller's cancel signal.
      signal: opts.signal ?? new AbortController().signal,
      limitBps: opts.limitBps,
      onProgress(received, total) {
        const now = Date.now()
        if (now - lastTick.t >= 500) {
          speed = ((received - lastTick.bytes) * 1000) / (now - lastTick.t)
          lastTick = { t: now, bytes: received }
        }
        const size = total || build.sizeBytes
        opts.onProgress?.({ progress: size ? Math.min(0.9, (received / size) * 0.9) : 0, bytesPerSec: speed })
      }
    })
    if (opts.verify !== false && build.sha256 && /^[a-f0-9]{64}$/i.test(build.sha256)) {
      const actual = await sha256File(archive)
      if (actual.toLowerCase() !== build.sha256.toLowerCase()) throw new Error(`Checksum mismatch for ${name}`)
    }
    opts.onProgress?.({ progress: 0.92 })

    await rm(staging, { recursive: true, force: true })
    await mkdir(staging, { recursive: true })
    if (format === 'zip') await extractZip(archive, { dir: staging })
    else if (format === 'tar') await run('tar', ['-xf', archive, '-C', staging])
    else await copyFile(archive, join(staging, build.executable.split(/[\\/]/).pop() || name))
    await hoistSingleFolder(staging, build.executable)
    if (process.platform !== 'win32') await makeExecutable(join(staging, build.executable))

    opts.onProgress?.({ progress: 0.98 })
    await rm(installDir, { recursive: true, force: true })
    await rename(staging, installDir)
  } finally {
    await rm(archive, { force: true })
    await rm(staging, { recursive: true, force: true })
  }
}

/** Archives often wrap everything in one folder; unwrap it when the executable is inside. */
async function hoistSingleFolder(dir: string, executable: string) {
  if (await exists(join(dir, executable))) return
  const entries = (await readdir(dir)).filter((e) => e !== '__MACOSX')
  if (entries.length !== 1) return
  const inner = join(dir, entries[0])
  if (!(await stat(inner)).isDirectory() || !(await exists(join(inner, executable)))) return
  const tmp = `${dir}.hoist`
  await rename(inner, tmp)
  await rm(dir, { recursive: true, force: true })
  await rename(tmp, dir)
}

/** chmod +x the executable; for a macOS .app, the binaries in Contents/MacOS. */
async function makeExecutable(p: string) {
  try {
    if (/\.app$/i.test(p)) {
      const macos = join(p, 'Contents', 'MacOS')
      for (const f of await readdir(macos)) await chmod(join(macos, f), 0o755)
    } else await chmod(p, 0o755)
  } catch {
    // Missing executable is reported when launching.
  }
}

async function exists(p: string) {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

export function sha256File(p: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(p)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject)
  })
}

export function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} failed: ${err.trim() || `exit code ${code}`}`))))
  })
}
