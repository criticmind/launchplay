import { spawn, type ChildProcess } from 'node:child_process'
import { access, chmod, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

export interface RunningGame {
  startedAt: number
  /** Resolves when the game process exits. */
  exited: Promise<{ code: number | null; durationMs: number }>
  kill(): void
}

/**
 * Starts a game and resolves once the process is running. On macOS a .app bundle is
 * started with `open -W`, which waits for the app to quit, so playtime is still tracked.
 */
export async function launchGame(opts: {
  installDir: string
  executable: string
  args?: string[]
  platform: NodeJS.Platform
  /** Command to run the game through, e.g. ["gamemoderun"]. */
  wrapper?: string[]
  env?: Record<string, string>
  /** Working folder, relative to installDir or absolute. Default: the executable's folder. */
  cwd?: string
}): Promise<RunningGame> {
  const exe = isAbsolute(opts.executable) ? opts.executable : join(opts.installDir, opts.executable)
  try {
    await stat(exe)
  } catch {
    throw new Error(`Executable not found: ${exe}`)
  }
  const args = opts.args ?? []
  const env = opts.env && Object.keys(opts.env).length ? { ...process.env, ...opts.env } : undefined
  const wrapper = opts.wrapper?.filter(Boolean) ?? []
  const cwd = opts.cwd ? (isAbsolute(opts.cwd) ? opts.cwd : join(opts.installDir, opts.cwd)) : dirname(exe)
  if (opts.platform === 'darwin' && /\.app\/?$/i.test(exe)) {
    return spawnTracked('open', ['-W', '-n', exe, ...(args.length ? ['--args', ...args] : [])], { env })
  }
  // Scripts run directly: make sure a shell script is executable, PowerShell goes through powershell.
  if (opts.platform !== 'win32' && /\.(sh|command|bash)$/i.test(exe)) await ensureExecutable(exe)
  if (wrapper.length) return spawnTracked(wrapper[0], [...wrapper.slice(1), exe, ...args], { cwd, env })
  if (opts.platform === 'win32' && /\.(bat|cmd)$/i.test(exe)) {
    const line = [exe, ...args].map((a) => `"${a.replace(/"/g, '""')}"`).join(' ')
    return spawnTracked('cmd.exe', ['/d', '/s', '/c', `"${line}"`], { cwd, env, windowsVerbatimArguments: true })
  }
  if (opts.platform === 'win32' && /\.ps1$/i.test(exe))
    return spawnTracked('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', exe, ...args], { cwd, env })
  return spawnTracked(exe, args, { cwd, env })
}

async function ensureExecutable(p: string) {
  try {
    await access(p, constants.X_OK)
  } catch {
    await chmod(p, 0o755).catch(() => undefined)
  }
}

/** Starts a process and resolves once it is running; `exited` tracks how long it ran. */
export async function spawnTracked(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; windowsVerbatimArguments?: boolean } = {}
): Promise<RunningGame> {
  const child: ChildProcess = spawn(cmd, args, { cwd: opts.cwd, env: opts.env, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: opts.windowsVerbatimArguments })
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve)
    child.once('error', reject)
  })
  const startedAt = Date.now()
  const exited = new Promise<{ code: number | null; durationMs: number }>((resolve) =>
    child.once('exit', (code) => resolve({ code, durationMs: Date.now() - startedAt }))
  )
  return { startedAt, exited, kill: () => child.kill() }
}
