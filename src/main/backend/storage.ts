import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'

/**
 * Plain-file storage under the data folder (layout: docs/storage.md).
 * JSON writes are atomic (temp file + rename), so a crash never leaves half a file.
 */
export class Storage {
  readonly root: string

  constructor(root: string) {
    this.root = resolve(root)
  }

  /** Absolute path inside the data folder. Throws if the result would escape it. */
  path(...parts: string[]): string {
    const p = resolve(this.root, ...parts)
    if (p !== this.root && !p.startsWith(this.root + sep)) throw new Error(`Path escapes the data folder: ${parts.join('/')}`)
    return p
  }

  gameDir(id: string) {
    return this.path('games', safeSegment(id))
  }

  catalogDir(id: string) {
    return this.path('catalogs', safeSegment(id))
  }

  async readJson<T>(file: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as T
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  }

  async writeJson(file: string, data: unknown): Promise<void> {
    await mkdir(dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    await rename(tmp, file)
  }

  async ensureDir(dir: string): Promise<void> {
    await mkdir(dir, { recursive: true })
  }

  async list(dir: string): Promise<string[]> {
    try {
      return (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw e
    }
  }

  async exists(p: string): Promise<boolean> {
    try {
      await stat(p)
      return true
    } catch {
      return false
    }
  }

  async remove(p: string): Promise<void> {
    await rm(p, { recursive: true, force: true })
  }
}

/** Ids come from remote manifests: keep them to a safe single path segment. */
export function safeSegment(id: string): string {
  const s = id.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^\.+/, '')
  if (!s) throw new Error(`Invalid id: ${JSON.stringify(id)}`)
  return s
}

export { join }
