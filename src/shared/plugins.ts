import { coerce, schemaFields, type ConfigObject, type SettingsSchema, type SettingsValue } from './settings-schema'
import type { GameBuild, GameManifest, LaunchScenario, Platform } from './types'

/**
 * Launcher plugins ("drivers"): extensions that install and run games through one interface.
 *
 * A game manifest says, for every build, which system it is made for (`platform`) and how it
 * is installed (`install`). The launcher's own OS is served by the built-in native plugin;
 * anything else (Windows games on macOS or Linux, console ROMs, DOS games) needs a plugin that
 * declares that platform: Wine, an emulator, DOSBox. See docs/plugins.md.
 */

/** Id of the built-in native plugin (builtin-plugins.ts), which also starts "direct" scenarios. */
const NATIVE_ID = 'launchplay.native'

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
  /**
   * Other names manifests can require or pick this plugin by: "wine" for any Wine-compatible
   * runner (the built-in Wine, Whisky, CrossOver), so manifests need not know plugin ids.
   */
  aliases?: string[]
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

/** Value of `runner` in a launch scenario that starts the executable (often a script) itself. */
export const DIRECT_RUNNER = 'direct'

/**
 * How the game starts on this machine, after the build's launch scenario for this host
 * (build.launch["macos-arm64" | "macos" | "*"]) was applied over the build's own fields.
 */
export interface ResolvedLaunch {
  /** Key of the scenario used, or undefined for the build's own fields. */
  scenario?: string
  /** The executable (or script) is started by LaunchPlay itself, not through a plugin. */
  direct: boolean
  executable: string
  args: string[]
  env: Record<string, string>
  /** Working folder relative to the install folder; default: the executable's folder. */
  cwd?: string
  /** Plugins chosen for the scenario's `requires`, in order. They add their environment (LP_WINE, WINEPREFIX…). */
  requires: string[]
  /** Per-game option values from the manifest, by plugin id and dotted key; only fields marked perGame. */
  overrides: Record<string, Record<string, SettingsValue>>
}

/**
 * How a game will be installed and run on this machine. Computed by the backend for every
 * library game (LibraryGame.run), so the UI can show "via Wine" or "needs a plugin".
 */
export type RunPlan =
  | { ok: true; pluginId: string; pluginName: string; build: GameBuild; native: boolean; launch: ResolvedLaunch }
  | {
      ok: false
      /** Platforms the game has builds for. Empty when the manifest has no builds at all. */
      platforms: string[]
      /** Plugins that would fit but cannot be used now, and why. */
      blocked: { pluginId: string; pluginName: string; reason: 'disabled' | 'unavailable'; message?: string }[]
      /** Requirements of a launch scenario that no installed plugin meets: each entry lists alternatives ("wine" or "whisky"). */
      missing?: string[][]
    }

/** Whether a plugin answers to a name used in a manifest: its id or one of its aliases ("wine"). */
export function pluginMatches(p: Pick<PluginDescriptor, 'id' | 'aliases'>, name: string): boolean {
  return p.id === name || (p.aliases ?? []).includes(name)
}

/** The launch (or setup) scenario of a build for this host: "<os>-<arch>", then "<os>", then "*". */
export function scenarioFor(build: GameBuild, host: Platform, arch?: string, field: 'launch' | 'setup' | 'update' = 'launch'): { key: string; scenario: LaunchScenario } | undefined {
  const scenarios = build[field]
  if (!scenarios) return undefined
  const a = arch === 'arm64' || arch === 'x64' ? arch : arch === 'aarch64' ? 'arm64' : arch === 'x86_64' ? 'x64' : arch
  for (const key of [a ? `${host}-${a}` : '', host, '*']) if (key && scenarios[key]) return { key, scenario: scenarios[key] }
  return undefined
}

/**
 * How the setup of an installed build runs on this host (build.setup), or its update command
 * (build.update), resolved like a launch: null when the build has none for this host.
 */
export function resolveSetup(build: GameBuild, plugins: PluginInfo[], host: Platform, arch?: string, field: 'setup' | 'update' = 'setup'): RunPlan | null {
  const sc = scenarioFor(build, host, arch, field)
  if (!sc) return null
  // The setup runs from the same files; its scenario stands in for the launch scenario.
  return resolveRun({ builds: [{ ...build, launch: { [sc.key]: sc.scenario } }] }, plugins, host, arch)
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
 * Picks the build, the plugin that installs and starts it, and how it starts (resolveLaunch).
 * For each build in preference order (orderBuilds), its launch scenario for this host decides:
 * - `requires`: plugins that must be installed and ready; an inner list gives alternatives;
 * - `runner`: "direct" starts the executable or script itself; a plugin id or alias starts it
 *   through that plugin; without it, a plugin is chosen by the build's platform (the native one
 *   for the host OS; build.runner is preferred among several).
 * The first build whose scenario can be met wins.
 */
export function resolveRun(manifest: Pick<GameManifest, 'builds'>, plugins: PluginInfo[], host: Platform, arch?: string): RunPlan {
  const blocked = new Map<string, Extract<RunPlan, { ok: false }>['blocked'][number]>()
  const missing: string[][] = []
  const usable = (p: PluginInfo) => p.enabled && p.status.state === 'ready'
  const live = (p: PluginInfo) => p.status.state !== 'error' && p.status.state !== 'unsupported-host'
  const block = (p: PluginInfo) => {
    if (!blocked.has(p.id))
      blocked.set(p.id, {
        pluginId: p.id,
        pluginName: p.name,
        reason: p.enabled ? 'unavailable' : 'disabled',
        ...(p.status.state === 'unavailable' ? { message: p.status.message } : {})
      })
  }

  builds: for (const build of orderBuilds(manifest.builds, host, arch)) {
    const sc = scenarioFor(build, host, arch)
    const requires: string[] = []
    for (const group of sc?.scenario.requires ?? []) {
      const alts = Array.isArray(group) ? group : [group]
      const candidates = alts.flatMap((name) => plugins.filter((p) => live(p) && pluginMatches(p, name)))
      const found = candidates.find(usable)
      if (found) {
        requires.push(found.id)
        continue
      }
      candidates.forEach(block)
      if (!missing.some((m) => m.join() === alts.join())) missing.push(alts)
      continue builds
    }

    const runner = sc?.scenario.runner
    const method = installMethodOf(build)
    let fitting: PluginInfo[]
    if (runner === DIRECT_RUNNER) fitting = plugins.filter((p) => p.id === NATIVE_ID)
    else if (runner)
      fitting = plugins.filter(
        (p) => live(p) && provides(p, 'runner') && pluginMatches(p, runner) && (!p.hosts || p.hosts.includes(host)) && p.installMethods.includes(method)
      )
    else
      fitting = plugins
        .filter((p) => live(p) && pluginFits(p, build, host))
        .sort((a, b) => Number(b.id === build.runner) - Number(a.id === build.runner))
    for (const p of fitting) {
      if (!usable(p)) {
        block(p)
        continue
      }
      const direct = runner === DIRECT_RUNNER || (build.platform === host && p.platforms.includes(HOST_PLATFORM))
      return {
        ok: true,
        pluginId: p.id,
        pluginName: p.name,
        build,
        native: direct,
        launch: resolveLaunch(build, sc, direct, [p.id, ...requires], plugins)
      }
    }
    if (runner && runner !== DIRECT_RUNNER && !fitting.length && !missing.some((m) => m.join() === runner)) missing.push([runner])
  }
  return {
    ok: false,
    platforms: [...new Set(manifest.builds.map((b) => b.platform))],
    blocked: [...blocked.values()],
    ...(missing.length ? { missing } : {})
  }
}

/** Applies a scenario over the build's own launch fields and keeps only allowed per-game overrides. */
function resolveLaunch(
  build: GameBuild,
  sc: { key: string; scenario: LaunchScenario } | undefined,
  direct: boolean,
  chosen: string[],
  plugins: PluginInfo[]
): ResolvedLaunch {
  const s = sc?.scenario ?? {}
  const overrides: ResolvedLaunch['overrides'] = {}
  for (const [name, o] of Object.entries(s.plugins ?? {})) {
    // A name may be an alias ("wine"): it applies to the chosen plugin that answers to it.
    const p = plugins.find((x) => chosen.includes(x.id) && pluginMatches(x, name)) ?? plugins.find((x) => pluginMatches(x, name))
    if (!p || !o.config) continue
    const allowed = new Map(schemaFields(p.settings).filter((f) => f.perGame).map((f) => [f.key, f]))
    for (const [key, raw] of Object.entries(o.config)) {
      const f = allowed.get(key)
      const v = f ? coerce(f, raw) : undefined
      if (v !== undefined) (overrides[p.id] ??= {})[key] = v
    }
  }
  return {
    ...(sc ? { scenario: sc.key } : {}),
    direct,
    executable: s.executable ?? build.executable,
    // Arguments of the build belong to its executable: a scenario with its own executable starts clean.
    args: s.args ?? (s.executable ? [] : (build.args ?? [])),
    env: { ...s.env },
    ...(s.cwd ? { cwd: s.cwd } : {}),
    requires: chosen.slice(1),
    overrides
  }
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
  'sega-game-gear': 'Sega Game Gear',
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
