import { spawn, type ChildProcess } from 'node:child_process'
import { stat } from 'node:fs/promises'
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
export async function launchGame(opts: { installDir: string; executable: string; args?: string[]; platform: NodeJS.Platform }): Promise<RunningGame> {
  const exe = isAbsolute(opts.executable) ? opts.executable : join(opts.installDir, opts.executable)
  try {
    await stat(exe)
  } catch {
    throw new Error(`Executable not found: ${exe}`)
  }
  const args = opts.args ?? []
  let child: ChildProcess
  if (opts.platform === 'darwin' && /\.app\/?$/i.test(exe)) {
    child = spawn('open', ['-W', '-n', exe, ...(args.length ? ['--args', ...args] : [])], { stdio: 'ignore' })
  } else if (opts.platform === 'win32' && /\.(bat|cmd)$/i.test(exe)) {
    const line = [exe, ...args].map((a) => `"${a.replace(/"/g, '""')}"`).join(' ')
    child = spawn('cmd.exe', ['/d', '/s', '/c', `"${line}"`], { cwd: dirname(exe), stdio: 'ignore', windowsVerbatimArguments: true, windowsHide: true })
  } else {
    child = spawn(exe, args, { cwd: dirname(exe), stdio: 'ignore' })
  }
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
