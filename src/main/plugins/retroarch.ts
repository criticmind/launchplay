import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { RETROARCH_PLUGIN } from '../../shared/builtin-plugins'
import { platformName } from '../../shared/plugins'
import { CORES, GAMEPAD_LAYOUT_OF, coreName, remapLines, SYSTEM_KEYS } from '../../shared/retroarch'
import type { RomPlatform } from '../../shared/roms'
import { getPath } from '../../shared/settings-schema'
import { installBuild } from '../backend/installer'
import { spawnTracked } from '../backend/launcher'
import { safeSegment } from '../backend/storage'
import type { LauncherPlugin, PluginContext } from './types'
import { findCommand } from './util'

/*
 * Super Nintendo and Sega 8/16-bit games through RetroArch: one program for every system,
 * with libretro cores as the emulators. RetroArch is not bundled; the user installs it and
 * its cores, and this plugin finds both.
 */

const FLATPAK_ID = 'org.libretro.RetroArch'

const str = (ctx: PluginContext, key: string) => {
  const v = getPath(ctx.config, key)
  return typeof v === 'string' ? v.trim() : ''
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

/** How to start RetroArch: a program and the arguments that come before RetroArch's own (flatpak run …). */
export interface RetroArchCommand {
  cmd: string
  prefix: string[]
  /** Folder of the program, for portable installs that keep cores next to it. */
  dir: string
}

/** RetroArch: the configured path, PATH, then the usual install locations of each OS. */
export async function findRetroArch(ctx: PluginContext): Promise<RetroArchCommand | null> {
  const configured = str(ctx, 'retroarch')
  const home = ctx.host.dirs.home
  const candidates = configured
    ? [configured]
    : ctx.host.os === 'macos'
      ? [
          'retroarch',
          '/Applications/RetroArch.app/Contents/MacOS/RetroArch',
          join(home, 'Applications/RetroArch.app/Contents/MacOS/RetroArch'),
          join(home, 'Library/Application Support/Steam/steamapps/common/RetroArch/RetroArch.app/Contents/MacOS/RetroArch')
        ]
      : ctx.host.os === 'windows'
        ? [
            'retroarch',
            'C:\\RetroArch-Win64\\retroarch.exe',
            'C:\\RetroArch\\retroarch.exe',
            join(ctx.host.dirs.appData, 'RetroArch', 'retroarch.exe'),
            'C:\\Program Files (x86)\\Steam\\steamapps\\common\\RetroArch\\retroarch.exe',
            'C:\\Program Files\\RetroArch\\retroarch.exe'
          ]
        : ['retroarch', '/usr/games/retroarch', join(home, '.local/share/Steam/steamapps/common/RetroArch/retroarch')]
  for (const c of candidates) {
    const found = await findCommand(c)
    if (found) return { cmd: found, prefix: [], dir: dirname(found) }
  }
  // Linux: the Flathub build, started through flatpak.
  if (!configured && ctx.host.os === 'linux') {
    const flatpak = await findCommand('flatpak')
    const installed = (await exists(`/var/lib/flatpak/app/${FLATPAK_ID}`)) || (await exists(join(home, '.local/share/flatpak/app', FLATPAK_ID)))
    if (flatpak && installed) return { cmd: flatpak, prefix: ['run', FLATPAK_ID], dir: '' }
  }
  return null
}

/** retroarch.cfg locations, to read libretro_directory (where RetroArch keeps its cores). */
function configFiles(ctx: PluginContext, ra: RetroArchCommand): string[] {
  const { home, appData } = ctx.host.dirs
  if (ctx.host.os === 'macos') return [join(home, 'Library/Application Support/RetroArch/config/retroarch.cfg')]
  if (ctx.host.os === 'windows') return [join(ra.dir, 'retroarch.cfg'), join(appData, 'RetroArch', 'retroarch.cfg')]
  return [join(appData, 'retroarch/retroarch.cfg'), join(home, '.config/retroarch/retroarch.cfg'), join(home, '.var/app', FLATPAK_ID, 'config/retroarch/retroarch.cfg')]
}

async function configuredCoresDir(ctx: PluginContext, ra: RetroArchCommand): Promise<string | null> {
  for (const file of configFiles(ctx, ra)) {
    const text = await readFile(file, 'utf8').catch(() => '')
    const m = text.match(/^\s*libretro_directory\s*=\s*"([^"]*)"/m)
    if (!m || !m[1] || m[1] === 'default') continue
    let dir = m[1]
    // "~/…" is the home folder; ":/…" or ":\…" is relative to RetroArch's own folder.
    if (dir.startsWith('~')) dir = join(ctx.host.dirs.home, dir.slice(1))
    else if (/^:[\\/]/.test(dir)) dir = join(ra.dir || dirname(file), dir.slice(2))
    return dir
  }
  return null
}

/** Folders to look for cores in: the configured one, RetroArch's own, then the usual ones. */
export async function coreDirs(ctx: PluginContext, ra: RetroArchCommand): Promise<string[]> {
  const configured = str(ctx, 'coresDir')
  if (configured) return [configured]
  const { home, appData } = ctx.host.dirs
  const dirs: (string | null)[] = [await configuredCoresDir(ctx, ra)]
  if (ctx.host.os === 'macos') dirs.push(join(home, 'Library/Application Support/RetroArch/cores'), join(ra.dir, '../Resources/cores'))
  else if (ctx.host.os === 'windows') dirs.push(join(ra.dir, 'cores'), join(appData, 'RetroArch', 'cores'))
  else
    dirs.push(
      join(appData, 'retroarch/cores'),
      join(home, '.config/retroarch/cores'),
      join(home, '.var/app', FLATPAK_ID, 'config/retroarch/cores'),
      join(home, 'snap/retroarch/current/.config/retroarch/cores'),
      ra.dir && join(ra.dir, 'cores'),
      '/usr/lib/libretro',
      '/usr/lib64/libretro',
      '/usr/lib/x86_64-linux-gnu/libretro',
      '/usr/lib/aarch64-linux-gnu/libretro',
      '/usr/local/lib/libretro'
    )
  return [...new Set(dirs.filter((d): d is string => Boolean(d)))]
}

const CORE_EXT: Record<string, string> = { macos: 'dylib', windows: 'dll', linux: 'so' }

/** The core that runs a system here: the chosen one, or the best installed one; null when none is installed. */
export async function findCore(ctx: PluginContext, ra: RetroArchCommand, platform: RomPlatform): Promise<{ id: string; path: string } | null> {
  const key = SYSTEM_KEYS[platform]
  const choice = str(ctx, `core.${key}`) || 'auto'
  if (choice === 'custom') {
    const file = str(ctx, `coreFile.${key}`)
    if (!file) return null
    return (await exists(file)) ? { id: file.split(/[\\/]/).pop()!.replace(/_libretro\.\w+$/, ''), path: file } : null
  }
  const ids = choice === 'auto' ? CORES[platform].map((c) => c.id) : [choice]
  const ext = CORE_EXT[ctx.host.os] ?? 'so'
  const dirs = await coreDirs(ctx, ra)
  for (const id of ids)
    for (const dir of dirs) {
      const path = join(dir, `${id}_libretro.${ext}`)
      if (await exists(path)) return { id, path }
    }
  return null
}

/** Whether any core for the plugin's systems is installed: tells the user what to do next. */
async function anyCore(ctx: PluginContext, ra: RetroArchCommand): Promise<boolean> {
  for (const p of RETROARCH_PLUGIN.platforms as RomPlatform[]) if (await findCore(ctx, ra, p)) return true
  return false
}

/**
 * Writes the gamepad layout of a launch: a remap file for the core and a config to append,
 * which points RetroArch's remap folder at it. Returns the config path, or null for the
 * default layout (nothing is written and RetroArch runs with the user's own remaps).
 */
export async function writeGamepadConfig(ctx: PluginContext, gameId: string, platform: RomPlatform, coreId: string): Promise<string | null> {
  const layout = GAMEPAD_LAYOUT_OF[platform]
  const chosen = getPath(ctx.config, `gamepad.${layout}`)
  const lines = remapLines(layout, chosen && typeof chosen === 'object' ? (chosen as Record<string, unknown>) : {})
  const dir = join(ctx.dataDir, 'remaps', safeSegment(gameId))
  await rm(dir, { recursive: true, force: true })
  if (!lines.length) return null
  const name = coreName(coreId)
  await mkdir(join(dir, name), { recursive: true })
  await writeFile(join(dir, name, `${name}.rmp`), `${lines.join('\n')}\n`)
  const cfg = join(dir, 'launchplay.cfg')
  const quoted = dir.replace(/"/g, '')
  await writeFile(
    cfg,
    [
      `input_remapping_directory = "${quoted}"`,
      'auto_remaps_enable = "true"',
      'input_remap_sort_by_controller_enable = "false"',
      // Keep the launcher's remap folder out of the user's own RetroArch config.
      'config_save_on_exit = "false"',
      'remap_save_on_exit = "false"',
      ''
    ].join('\n')
  )
  return cfg
}

/** Super Nintendo, Mega Drive / Genesis, Master System and Game Gear through RetroArch. */
export const retroarchPlugin: LauncherPlugin = {
  descriptor: RETROARCH_PLUGIN,
  async check(ctx) {
    const ra = await findRetroArch(ctx)
    if (!ra) {
      const configured = str(ctx, 'retroarch')
      return {
        state: 'unavailable',
        message: configured
          ? `RetroArch not found at ${configured}`
          : ctx.host.os === 'macos'
            ? 'RetroArch is not installed. Download it from retroarch.com or install it with "brew install --cask retroarch".'
            : ctx.host.os === 'windows'
              ? 'RetroArch is not installed. Download it from retroarch.com or install it from Steam.'
              : 'RetroArch is not installed. Install the retroarch package of your distribution or the Flathub app.'
      }
    }
    if (!(await anyCore(ctx, ra)))
      return {
        state: 'unavailable',
        message: 'RetroArch has no cores for these consoles. In RetroArch open Online Updater → Core Downloader and install Snes9x and Genesis Plus GX, or set the cores folder.'
      }
    return { state: 'ready' }
  },
  async install(job) {
    // A ROM is kept as the single file; an archive is unpacked (the ROM is its executable).
    await installBuild(job)
  },
  async launch(job, ctx) {
    const ra = await findRetroArch(ctx)
    if (!ra) throw new Error('RetroArch is not installed')
    const platform = job.build.platform as RomPlatform
    if (!CORES[platform]) throw new Error(`RetroArch plugin does not run ${platformName(platform)} games`)
    const rom = isAbsolute(job.executable) ? job.executable : join(job.installDir, job.executable)
    if (!(await exists(rom))) throw new Error(`ROM not found: ${rom}`)
    const core = await findCore(ctx, ra, platform)
    if (!core) {
      const wanted = CORES[platform].find((c) => c.id === str(ctx, `core.${SYSTEM_KEYS[platform]}`))?.name ?? CORES[platform][0].name
      throw new Error(`No RetroArch core for ${platformName(platform)}: install ${wanted} in RetroArch (Online Updater → Core Downloader) or choose a core file in the plugin settings`)
    }
    const args = [...ra.prefix, '-L', core.path]
    if (getPath(ctx.config, 'fullscreen') === true) args.push('--fullscreen')
    const cfg = await writeGamepadConfig(ctx, job.game.id, platform, core.id)
    if (cfg) args.push('--appendconfig', cfg)
    const extra = getPath(ctx.config, 'extraArgs')
    if (Array.isArray(extra)) args.push(...extra.filter((a): a is string => typeof a === 'string' && a.length > 0))
    args.push(...job.args, rom)
    return spawnTracked(ra.cmd, args, { cwd: job.cwd ?? dirname(rom), env: { ...process.env, ...job.env } })
  },
  /** For a game's own script that `requires` RetroArch: LP_RETROARCH, the program to call. */
  async environment(_job, ctx) {
    const ra = await findRetroArch(ctx)
    if (!ra) throw new Error('RetroArch is not installed')
    return { LP_RETROARCH: ra.cmd }
  },
  async uninstall({ game }, ctx) {
    await rm(join(ctx.dataDir, 'remaps', safeSegment(game.id)), { recursive: true, force: true })
  }
}

