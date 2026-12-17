import { constants } from 'node:fs'
import { access, cp, lstat, readdir, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'

/** Total size of a file or folder (symlinks are not followed). */
export async function pathSize(p: string): Promise<number> {
  const st = await lstat(p)
  if (!st.isDirectory()) return st.size
  let total = 0
  for (const e of await readdir(p)) total += await pathSize(join(p, e))
  return total
}

const WIN_EXE = /\.(exe|bat|cmd)$/i
const UNIX_EXE = /\.(sh|x86_64|x86|appimage|command)$/i
const SKIP_DIR = /^(\.|__MACOSX$|node_modules$)/

/**
 * Finds launchable files in a folder, best guess first: shallow paths before deep ones,
 * .app bundles on macOS, .exe on Windows, executable files on Linux. Paths are relative.
 */
export async function findExecutables(root: string, platform: NodeJS.Platform, limit = 20): Promise<string[]> {
  const found: { path: string; depth: number; score: number }[] = []
  async function walk(dir: string, depth: number) {
    if (depth > 4 || found.length > 200) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const full = join(dir, e.name)
      const rel = relative(root, full).split('\\').join('/')
      if (e.isDirectory()) {
        if (/\.app$/i.test(e.name)) {
          if (platform === 'darwin') found.push({ path: rel, depth, score: 0 })
          continue // never look inside bundles
        }
        if (!SKIP_DIR.test(e.name)) await walk(full, depth + 1)
        continue
      }
      if (!e.isFile()) continue
      if (/crash|unins|setup|redist|vc_?redist|dxsetup|helper/i.test(e.name)) continue
      if (platform === 'win32') {
        if (WIN_EXE.test(e.name)) found.push({ path: rel, depth, score: /\.exe$/i.test(e.name) ? 0 : 1 })
      } else if (UNIX_EXE.test(e.name) || (!/\.[a-z0-9]{1,5}$/i.test(e.name) && (await isExecutable(full)))) {
        found.push({ path: rel, depth, score: /\.(sh|command)$/i.test(e.name) ? 1 : 0 })
      }
    }
  }
  await walk(root, 0)
  return found
    .sort((a, b) => a.depth - b.depth || a.score - b.score || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map((f) => f.path)
}

async function isExecutable(p: string): Promise<boolean> {
  try {
    await access(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export async function copyInto(src: string, dest: string): Promise<void> {
  await cp(src, dest, { recursive: true, verbatimSymlinks: true, errorOnExist: false, force: true })
}

export async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}
