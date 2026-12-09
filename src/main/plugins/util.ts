import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'

/** Finds a command: an absolute path that exists, or a name looked up in PATH. */
export async function findCommand(cmd: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  if (!cmd) return null
  if (isAbsolute(cmd)) return (await isRunnable(cmd)) ? cmd : null
  if (/[\\/]/.test(cmd)) return null
  const exts = process.platform === 'win32' ? (env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';') : ['']
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const p = join(dir, cmd + ext)
      if (await isRunnable(p)) return p
    }
  }
  return null
}

async function isRunnable(p: string): Promise<boolean> {
  try {
    if (!(await stat(p)).isFile()) return false
    if (process.platform !== 'win32') await access(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** First command of the list that can be found. */
export async function firstCommand(cmds: string[], env?: NodeJS.ProcessEnv): Promise<string | null> {
  for (const c of cmds) {
    const found = await findCommand(c, env)
    if (found) return found
  }
  return null
}

/** "NAME=value" lines into an object; lines without "=" and comments (#) are skipped. */
export function parseEnv(lines: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!Array.isArray(lines)) return out
  for (const line of lines) {
    if (typeof line !== 'string' || line.trim().startsWith('#')) continue
    const i = line.indexOf('=')
    const name = line.slice(0, i).trim()
    if (i > 0 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) out[name] = line.slice(i + 1)
  }
  return out
}

/** Splits a command line into words; double and single quotes group words. */
export function splitCommand(line: string): string[] {
  const out: string[] = []
  for (const m of line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) out.push(m[1] ?? m[2] ?? m[3])
  return out
}
