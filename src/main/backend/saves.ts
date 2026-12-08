import { cp, lstat, mkdir, readdir, rm } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { Platform, SaveBackup, SaveLocation } from '../../shared/types'
import { pathSize } from './fsutil'
import { expandVars, type KnownDirs } from './paths'

/**
 * Save-file backups: saves/<gameId>/<backupId>/{backup.json, files/<n>/...}.
 *
 * Each manifest save location ("{appData}/Game/Saves/*") is split into a root folder
 * without wildcards ("{appData}/Game/Saves") and a pattern ("*"). Matched files are copied
 * into files/<n>/ relative to the root. backup.json keeps the root *template*, so a backup
 * restores to the right place on another machine or user account.
 */

/** backup.json: the public SaveBackup plus what is needed to restore it. */
export interface StoredBackup extends SaveBackup {
  roots: { template: string; pattern: string }[]
}

export interface ResolvedLocation {
  template: string
  pattern: string
  root: string
}

/** Locations for this platform with variables expanded. {installDir} locations need an install path. */
export function resolveLocations(saves: SaveLocation[] | undefined, platform: Platform, dirs: KnownDirs, installDir?: string): ResolvedLocation[] {
  const out: ResolvedLocation[] = []
  for (const s of saves ?? []) {
    if (s.platform !== 'all' && s.platform !== platform) continue
    if (s.path.includes('{installDir}') && !installDir) continue
    const { template, pattern } = splitPattern(s.path)
    out.push({ template, pattern, root: expandVars(template, { ...dirs, installDir }) })
  }
  return out
}

/** "{home}/Game/saves/*.sav" -> { template: "{home}/Game/saves", pattern: "*.sav" }. No wildcard: the whole path. */
export function splitPattern(path: string): { template: string; pattern: string } {
  const parts = path.replace(/\\/g, '/').replace(/\/+$/, '').split('/')
  const i = parts.findIndex((p) => /[*?[]/.test(p))
  if (i === -1) return { template: parts.join('/'), pattern: '**' }
  return { template: parts.slice(0, i).join('/'), pattern: parts.slice(i).join('/') }
}

/** Glob segment -> RegExp: `*` and `?` within a segment, `**` across segments. */
export function globToRegExp(pattern: string): RegExp {
  let re = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]
    if (c === '*' && pattern[i + 1] === '*') {
      re += '.*'
      i++
      if (pattern[i + 1] === '/') i++
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`)
}

/** Top-level matches of a location (files or folders, relative to the root). */
export async function matchLocation(loc: ResolvedLocation): Promise<string[]> {
  const re = globToRegExp(loc.pattern)
  const out: string[] = []
  async function walk(dir: string) {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const full = join(dir, e.name)
      const rel = relative(loc.root, full).split(sep).join('/')
      if (re.test(rel)) out.push(rel)
      else if (e.isDirectory()) await walk(full)
    }
  }
  if (loc.pattern === '**') {
    // A plain path: the file or folder itself.
    try {
      await lstat(loc.root)
      return ['.']
    } catch {
      return []
    }
  }
  await walk(loc.root)
  return out
}

async function countFiles(p: string): Promise<number> {
  const st = await lstat(p)
  if (!st.isDirectory()) return 1
  let n = 0
  for (const e of await readdir(p)) n += await countFiles(join(p, e))
  return n
}

/** Copies the current save files into `dest/files/<n>/`. Returns null when there is nothing to back up. */
export async function copyOut(locs: ResolvedLocation[], dest: string): Promise<{ sizeBytes: number; fileCount: number } | null> {
  let sizeBytes = 0
  let fileCount = 0
  for (const [n, loc] of locs.entries()) {
    for (const rel of await matchLocation(loc)) {
      const src = rel === '.' ? loc.root : join(loc.root, rel)
      const target = rel === '.' ? join(dest, 'files', String(n), '_') : join(dest, 'files', String(n), rel)
      await mkdir(join(target, '..'), { recursive: true })
      await cp(src, target, { recursive: true, verbatimSymlinks: true })
      sizeBytes += await pathSize(src)
      fileCount += await countFiles(src)
    }
  }
  return fileCount ? { sizeBytes, fileCount } : null
}

/** Replaces the current save files with the backup's. Locations are re-resolved on this machine. */
export async function copyIn(backupDir: string, backup: StoredBackup, dirs: KnownDirs, installDir?: string): Promise<void> {
  for (const [n, r] of backup.roots.entries()) {
    if (r.template.includes('{installDir}') && !installDir) throw new Error('The game must be installed to restore these saves')
    const loc: ResolvedLocation = { ...r, root: expandVars(r.template, { ...dirs, installDir }) }
    const from = join(backupDir, 'files', String(n))
    let entries: string[]
    try {
      entries = await readdir(from)
    } catch {
      continue
    }
    // Remove what the pattern matches now, then put the backup in place.
    for (const rel of await matchLocation(loc)) await rm(rel === '.' ? loc.root : join(loc.root, rel), { recursive: true, force: true })
    if (r.pattern === '**' && entries.length === 1 && entries[0] === '_') {
      await mkdir(join(loc.root, '..'), { recursive: true })
      await cp(join(from, '_'), loc.root, { recursive: true, verbatimSymlinks: true })
    } else {
      await mkdir(loc.root, { recursive: true })
      for (const e of entries) await cp(join(from, e), join(loc.root, e), { recursive: true, verbatimSymlinks: true, force: true })
    }
  }
}

/** Backup ids are ISO times that are safe as folder names: 2026-12-06T20-49-00-123Z */
export function newBackupId(now = new Date()): string {
  return now.toISOString().replace(/:/g, '-').replace('.', '-')
}
