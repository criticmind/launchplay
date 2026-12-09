import type { PluginDescriptor, PluginStatus } from '../../shared/plugins'
import type { ConfigObject } from '../../shared/settings-schema'
import type { AppSettings, GameBuild, GameManifest, Platform } from '../../shared/types'
import type { InstallProgress } from '../backend/installer'
import type { RunningGame } from '../backend/launcher'
import type { Fetcher } from '../backend/net'
import type { KnownDirs } from '../backend/paths'

/**
 * The interface every launcher plugin implements, built-in or external.
 * The backend picks a plugin per game (resolveRun) and calls install/launch on it;
 * a plugin never touches the library state itself.
 */
export interface LauncherPlugin {
  descriptor: PluginDescriptor
  /** Whether the plugin can work right now (e.g. Wine is installed). Called on startup and after its settings change. */
  check(ctx: PluginContext): Promise<PluginStatus>
  /** Puts the build's files into job.installDir. */
  install(job: InstallJob, ctx: PluginContext): Promise<void>
  /** Starts the installed game and resolves once its process is running. */
  launch(job: LaunchJob, ctx: PluginContext): Promise<RunningGame>
  /** Cleans up what the plugin keeps outside the install folder (e.g. a Wine prefix). Optional. */
  uninstall?(job: { game: GameManifest; installDir: string }, ctx: PluginContext): Promise<void>
}

/**
 * What a plugin sees of the app. `settings` is the global settings object: app settings plus
 * every plugin's resolved config under settings.plugins, so a plugin can read another
 * plugin's options (an emulator front-end reading a BIOS folder set elsewhere, for example).
 */
export interface PluginContext {
  /** Live snapshot of the global settings. Read-only: change settings through the API. */
  readonly settings: AppSettings
  /** This plugin's options, defaults filled in. */
  readonly config: ConfigObject
  /** Another plugin's options, or undefined when it is not installed. */
  configOf(pluginId: string): ConfigObject | undefined
  host: { platform: NodeJS.Platform; os: Platform; arch: string; dirs: KnownDirs }
  /** A folder of the plugin's own in the data folder (plugin-data/<id>), created on demand. */
  dataDir: string
  log(message: string): void
}

export interface InstallJob {
  game: GameManifest
  build: GameBuild
  installDir: string
  downloadsDir: string
  fetcher: Fetcher
  limitBps?: number | null
  signal?: AbortSignal
  onProgress(p: InstallProgress): void
}

export interface LaunchJob {
  game: GameManifest
  build: GameBuild
  installDir: string
  /** build.args with {home}, {appData}, {documents} and {installDir} substituted. */
  args: string[]
}
