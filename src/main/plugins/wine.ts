import { mkdir, rm, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { WINE_PLUGIN } from '../../shared/builtin-plugins'
import { getPath } from '../../shared/settings-schema'
import { installBuild } from '../backend/installer'
import { spawnTracked } from '../backend/launcher'
import { safeSegment } from '../backend/storage'
import type { LauncherPlugin, PluginContext } from './types'
import { firstCommand, parseEnv } from './util'

const str = (ctx: PluginContext, key: string) => {
  const v = getPath(ctx.config, key)
  return typeof v === 'string' ? v.trim() : ''
}

/** Wine binaries tried when the setting is empty: PATH, then the usual macOS app bundles. */
const DEFAULT_BINARIES = [
  'wine64',
  'wine',
  '/Applications/Wine Stable.app/Contents/Resources/wine/bin/wine64',
  '/Applications/Wine Stable.app/Contents/Resources/wine/bin/wine',
  '/Applications/Wine Staging.app/Contents/Resources/wine/bin/wine64',
  '/opt/homebrew/bin/wine64',
  '/usr/local/bin/wine64'
]

async function wineBinary(ctx: PluginContext): Promise<string | null> {
  const configured = str(ctx, 'binary')
  return firstCommand(configured ? [configured] : DEFAULT_BINARIES)
}

/** Prefix folder for a game: one per game or one shared, under the configured root. */
export function prefixFor(ctx: PluginContext, gameId: string): string {
  const root = str(ctx, 'prefix.root') || join(ctx.dataDir, 'prefixes')
  return join(root, getPath(ctx.config, 'prefix.mode') === 'shared' ? 'shared' : safeSegment(gameId))
}

/** Environment and arguments for running `exe` under Wine with the plugin's options. */
export function wineCommand(ctx: PluginContext, gameId: string, exe: string, args: string[]): { args: string[]; env: Record<string, string> } {
  const env: Record<string, string> = { WINEPREFIX: prefixFor(ctx, gameId) }
  if (getPath(ctx.config, 'sync.esync') === true) env.WINEESYNC = '1'
  if (getPath(ctx.config, 'sync.fsync') === true) env.WINEFSYNC = '1'
  if (getPath(ctx.config, 'graphics.dxvk') === true) env.WINEDLLOVERRIDES = 'd3d9,d3d10core,d3d11,dxgi=n,b'
  const debug = getPath(ctx.config, 'debug')
  env.WINEDEBUG = debug === 'verbose' ? '' : debug === 'errors' ? 'err+all,fixme-all' : '-all'
  Object.assign(env, parseEnv(getPath(ctx.config, 'env')))
  const desktop = getPath(ctx.config, 'desktop.enabled') === true ? `/desktop=LaunchPlay,${str(ctx, 'desktop.size') || '1920x1080'}` : null
  return { args: desktop ? ['explorer', desktop, exe, ...args] : [exe, ...args], env }
}

/** Windows builds on macOS and Linux. */
export const winePlugin: LauncherPlugin = {
  descriptor: WINE_PLUGIN,
  async check(ctx) {
    if (await wineBinary(ctx)) return { state: 'ready' }
    const configured = str(ctx, 'binary')
    return {
      state: 'unavailable',
      message: configured
        ? `Wine not found at ${configured}`
        : ctx.host.os === 'macos'
          ? 'Wine is not installed. Install it with "brew install --cask wine-stable" or set its path.'
          : 'Wine is not installed. Install the wine package of your distribution or set its path.'
    }
  },
  async install(job) {
    // Unpacking is the same as for native games; Windows executables need no chmod, harmlessly done.
    await installBuild(job)
  },
  async launch(job, ctx) {
    const wine = await wineBinary(ctx)
    if (!wine) throw new Error('Wine is not installed')
    const exe = isAbsolute(job.executable) ? job.executable : join(job.installDir, job.executable)
    try {
      await stat(exe)
    } catch {
      throw new Error(`Executable not found: ${exe}`)
    }
    const cmd = wineCommand(ctx, job.game.id, exe, job.args)
    // Wine creates the prefix on first run; only its parent must exist.
    await mkdir(join(cmd.env.WINEPREFIX, '..'), { recursive: true })
    return spawnTracked(wine, cmd.args, { cwd: job.cwd ?? join(exe, '..'), env: { ...process.env, ...cmd.env, ...job.env } })
  },
  /** For a game's own script that `requires` Wine: LP_WINE (the binary), WINEPREFIX and the options' variables. */
  async environment({ game }, ctx) {
    const wine = await wineBinary(ctx)
    if (!wine) throw new Error('Wine is not installed')
    const { env } = wineCommand(ctx, game.id, '', [])
    await mkdir(join(env.WINEPREFIX, '..'), { recursive: true })
    const desktop: Record<string, string> = getPath(ctx.config, 'desktop.enabled') === true ? { LP_WINE_DESKTOP: str(ctx, 'desktop.size') || '1920x1080' } : {}
    return { LP_WINE: wine, ...env, ...desktop }
  },
  async uninstall({ game }, ctx) {
    // Only on request: a prefix may hold the game's saves. A shared prefix always stays.
    if (getPath(ctx.config, 'prefix.mode') !== 'shared' && getPath(ctx.config, 'prefix.removeOnUninstall') === true) await rm(prefixFor(ctx, game.id), { recursive: true, force: true })
  }
}
