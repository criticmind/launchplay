import type { ConfigObject, SettingsSchema } from './settings-schema'
import type { GameBuild, GameManifest, Platform } from './types'

/**
 * Launcher plugins ("drivers"): extensions that install and run games through one interface.
 *
 * A game manifest says, for every build, which system it is made for (`platform`) and how it
 * is installed (`install`). The launcher's own OS is served by the built-in native plugin;
 * anything else (Windows games on macOS or Linux, console ROMs, DOS games) needs a plugin that
 * declares that platform: Wine, an emulator, DOSBox. See docs/plugins.md.
 */

/** Token in PluginDescriptor.platforms that means "whatever OS the launcher runs on". */
export const HOST_PLATFORM = 'host'

/** How a build is installed. Plugins may add their own methods; these two are built in. */
export type InstallMethod = 'archive' | 'file' | (string & {})

/**
 * What a plugin does: `runner` installs and runs games (the default), `metadata` finds titles,
 * descriptions and art for games (docs/metadata.md). A plugin may do both.
 */
export type PluginCapability = 'runner' | 'metadata'

/** Static description of a plugin: plugin.json for external plugins, a constant for built-in ones. */
export interface PluginDescriptor {
  id: string
  name: string
  version: string
  description?: string
  author?: string
  homepage?: string
  /** Systems whose builds this plugin installs and runs: "windows", "sega-genesis", or "host". */
  platforms: string[]
  /** Host OSes the plugin works on. Default: all. */
  hosts?: Platform[]
  /** Install methods the plugin handles. */
  installMethods: InstallMethod[]
  /** Optional options, in the unified settings format (settings-schema.ts). */
  settings?: SettingsSchema
  /** Default: ["runner"]. A metadata-only plugin has no platforms and never runs games. */
  provides?: PluginCapability[]
}

export function provides(p: Pick<PluginDescriptor, 'provides'>, capability: PluginCapability): boolean {
  return (p.provides ?? ['runner']).includes(capability)
}

export type PluginStatus =
  | { state: 'ready' }
  /** Works on this OS but something is missing, e.g. Wine is not installed. */
  | { state: 'unavailable'; message: string }
  /** Not made for this OS (e.g. Wine on Windows). */
  | { state: 'unsupported-host' }
  /** The plugin's files are broken (bad plugin.json). */
  | { state: 'error'; message: string }

/** What the UI knows about an installed plugin. */
export interface PluginInfo extends PluginDescriptor {
  kind: 'builtin' | 'external'
  /** Built-in plugins the launcher cannot work without (the native one) cannot be disabled. */
  required?: boolean
  enabled: boolean
  status: PluginStatus
  /** Folder of an external plugin. */
  path?: string
}

/** One plugin's entry in the global settings object: settings.plugins[<id>]. */
export interface PluginSettings {
  enabled: boolean
  /** Values of the plugin's settings schema, defaults filled in. */
  config: ConfigObject
}

/**
 * How a game will be installed and run on this machine. Computed by the backend for every
 * library game (LibraryGame.run), so the UI can show "via Wine" or "needs a plugin".
 */
export type RunPlan =
  | { ok: true; pluginId: string; pluginName: string; build: GameBuild; native: boolean }
  | {
      ok: false
      /** Platforms the game has builds for. Empty when the manifest has no builds at all. */
      platforms: string[]
      /** Plugins that would fit but cannot be used now, and why. */
      blocked: { pluginId: string; pluginName: string; reason: 'disabled' | 'unavailable'; message?: string }[]
    }

/** Install method of a build: the manifest's `install`, or a guess from the file name. */
export function installMethodOf(build: Pick<GameBuild, 'install' | 'url'>): InstallMethod {
  if (build.install) return build.install
  let name = build.url
  try {
    name = new URL(build.url).pathname
  } catch {
    // a plain path
  }
  return /\.(zip|tar|tgz|tar\.gz|tar\.xz|txz|tar\.bz2|tbz2?)$/i.test(name) ? 'archive' : 'file'
}

/** Whether a plugin, by its description alone, can handle a build on the given host OS. */
export function pluginFits(p: PluginDescriptor, build: GameBuild, host: Platform): boolean {
  if (!provides(p, 'runner')) return false
  if (p.hosts && !p.hosts.includes(host)) return false
  const platformOk = p.platforms.includes(build.platform) || (build.platform === host && p.platforms.includes(HOST_PLATFORM))
  return platformOk && p.installMethods.includes(installMethodOf(build))
}

/**
 * Orders builds by preference: builds for the host OS first (exact arch, then universal,
 * then any), then the other platforms in manifest order, each sorted the same way.
 */
export function orderBuilds(builds: GameBuild[], host: Platform, arch?: string): GameBuild[] {
  const platforms = [...new Set(builds.map((b) => b.platform))].sort((a, b) => Number(b === host) - Number(a === host))
  const rank = (b: GameBuild) => (b.arch === arch ? 0 : b.arch === 'universal' || !b.arch ? 1 : 2)
  return platforms.flatMap((p) => builds.filter((b) => b.platform === p).sort((a, b) => rank(a) - rank(b)))
}

/**
 * Picks the build and plugin to install a game with. A build's `runner` names a preferred
 * plugin; otherwise the first ready plugin that fits wins, the native one first since builds
 * for the host OS come first.
 */
export function resolveRun(manifest: Pick<GameManifest, 'builds'>, plugins: PluginInfo[], host: Platform, arch?: string): RunPlan {
  const blocked = new Map<string, Extract<RunPlan, { ok: false }>['blocked'][number]>()
  for (const build of orderBuilds(manifest.builds, host, arch)) {
    const fitting = plugins
      .filter((p) => p.status.state !== 'error' && p.status.state !== 'unsupported-host' && pluginFits(p, build, host))
      .sort((a, b) => Number(b.id === build.runner) - Number(a.id === build.runner))
    for (const p of fitting) {
      if (p.enabled && p.status.state === 'ready')
        return { ok: true, pluginId: p.id, pluginName: p.name, build, native: build.platform === host && p.platforms.includes(HOST_PLATFORM) }
      if (!blocked.has(p.id))
        blocked.set(p.id, {
          pluginId: p.id,
          pluginName: p.name,
          reason: p.enabled ? 'unavailable' : 'disabled',
          ...(p.status.state === 'unavailable' ? { message: p.status.message } : {})
        })
    }
  }
  return { ok: false, platforms: [...new Set(manifest.builds.map((b) => b.platform))], blocked: [...blocked.values()] }
}

/** Display names of well-known platforms; manifests may use any other lowercase id. */
export const PLATFORM_NAMES: Record<string, string> = {
  macos: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
  dos: 'MS-DOS',
  web: 'Web',
  nes: 'NES',
  snes: 'Super Nintendo',
  n64: 'Nintendo 64',
  gb: 'Game Boy',
  gbc: 'Game Boy Color',
  gba: 'Game Boy Advance',
  nds: 'Nintendo DS',
  'sega-master-system': 'Sega Master System',
  'sega-genesis': 'Sega Genesis / Mega Drive',
  'sega-cd': 'Sega CD',
  'sega-saturn': 'Sega Saturn',
  'sega-dreamcast': 'Sega Dreamcast',
  ps1: 'PlayStation',
  ps2: 'PlayStation 2',
  psp: 'PlayStation Portable'
}

export function platformName(id: string): string {
  return PLATFORM_NAMES[id] ?? id
}
