import { cp, mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { NATIVE_PLUGIN_ID } from '../../shared/builtin-plugins'
import { resolveRun, resolveSetup, type PluginInfo, type PluginSettings, type PluginStatus, type RunPlan } from '../../shared/plugins'
import { applyPatch, resolveConfig, type ConfigObject, type SettingsValue } from '../../shared/settings-schema'
import type { AppSettings, GameBuild, GameManifest, Platform } from '../../shared/types'
import type { Fetcher } from '../backend/net'
import type { KnownDirs } from '../backend/paths'
import { safeSegment, type Storage } from '../backend/storage'
import { declarativePlugin, parsePluginFile, PLUGIN_FILE } from './declarative'
import type { LauncherPlugin, PluginContext } from './types'

/** What settings.json keeps per plugin: only what the user changed. */
export type StoredPluginSettings = Record<string, { enabled?: boolean; config?: ConfigObject }>

interface Entry {
  plugin: LauncherPlugin | null
  kind: 'builtin' | 'external'
  path?: string
  status: PluginStatus
  /** For a broken external plugin: the folder name stands in for the descriptor. */
  brokenId?: string
}

export interface RegistryOptions {
  storage: Storage
  builtins: LauncherPlugin[]
  host: { platform: NodeJS.Platform; os: Platform; arch: string; dirs: KnownDirs }
  /** Stored plugin settings (settings.json → plugins). */
  stored(): StoredPluginSettings
  /** Persists new plugin settings. */
  save(next: StoredPluginSettings): Promise<void>
  /** The global settings object handed to plugins. */
  appSettings(): AppSettings
  /** Network access for plugins (metadata lookups). */
  fetch?: Fetcher
}

/**
 * Installed plugins: the built-in ones plus external plugins from <data>/plugins/<id>/plugin.json.
 * Keeps their statuses (check results), builds their contexts and resolves which one runs a game.
 */
export class PluginRegistry {
  private entries = new Map<string, Entry>()

  constructor(private opts: RegistryOptions) {}

  private get dir() {
    return this.opts.storage.path('plugins')
  }

  async load(): Promise<void> {
    this.entries.clear()
    for (const p of this.opts.builtins) this.entries.set(p.descriptor.id, { plugin: p, kind: 'builtin', status: { state: 'ready' } })
    for (const name of await this.opts.storage.list(this.dir)) {
      const path = join(this.dir, name)
      try {
        const file = parsePluginFile(JSON.parse(await readFile(join(path, PLUGIN_FILE), 'utf8')))
        if (this.entries.has(file.id)) throw new Error(`plugin.json: id "${file.id}" is already used by another plugin`)
        this.entries.set(file.id, { plugin: declarativePlugin(file, path), kind: 'external', path, status: { state: 'ready' } })
      } catch (e) {
        this.entries.set(`broken:${name}`, { plugin: null, kind: 'external', path, brokenId: name, status: { state: 'error', message: (e as Error).message } })
      }
    }
    await this.refresh()
  }

  /** Re-runs check() of every plugin, or of one. */
  async refresh(id?: string): Promise<void> {
    const ids = id ? [id] : [...this.entries.keys()]
    await Promise.all(
      ids.map(async (pid) => {
        const e = this.entries.get(pid)
        if (!e?.plugin) return
        const hosts = e.plugin.descriptor.hosts
        if (hosts && !hosts.includes(this.opts.host.os)) {
          e.status = { state: 'unsupported-host' }
          return
        }
        try {
          e.status = await e.plugin.check(this.context(pid))
        } catch (err) {
          e.status = { state: 'unavailable', message: (err as Error).message }
        }
      })
    )
  }

  get(id: string): LauncherPlugin | undefined {
    return this.entries.get(id)?.plugin ?? undefined
  }

  private enabled(id: string): boolean {
    if (id === NATIVE_PLUGIN_ID) return true
    return this.opts.stored()[id]?.enabled ?? true
  }

  /** The effective options of a plugin: stored values checked against its schema, defaults for the rest. */
  config(id: string, overrides?: Record<string, SettingsValue>): ConfigObject | undefined {
    const p = this.get(id)
    if (!p) return undefined
    let stored = this.opts.stored()[id]?.config ?? {}
    // Per-game values from a manifest's launch scenario, already limited to perGame fields.
    if (overrides && Object.keys(overrides).length) stored = applyPatch(p.descriptor.settings, stored, overrides)
    return resolveConfig(p.descriptor.settings, stored)
  }

  /** settings.plugins of the global settings object. */
  settingsObject(): Record<string, PluginSettings> {
    const out: Record<string, PluginSettings> = {}
    for (const [id, e] of this.entries) if (e.plugin) out[id] = { enabled: this.enabled(id), config: this.config(id)! }
    return out
  }

  list(): PluginInfo[] {
    return [...this.entries.entries()].map(([id, e]) =>
      e.plugin
        ? {
            ...structuredClone(e.plugin.descriptor),
            kind: e.kind,
            ...(id === NATIVE_PLUGIN_ID ? { required: true } : {}),
            enabled: this.enabled(id),
            status: e.status,
            ...(e.path ? { path: e.path } : {})
          }
        : {
            id,
            name: e.brokenId ?? id,
            version: '',
            platforms: [],
            installMethods: [],
            kind: e.kind,
            enabled: false,
            status: e.status,
            path: e.path
          }
    )
  }

  /** Enabled plugins that look up game metadata, with their ids. */
  metadataPlugins(): { id: string; plugin: LauncherPlugin }[] {
    return [...this.entries.entries()].flatMap(([id, e]) =>
      e.plugin?.searchMetadata && this.enabled(id) && e.status.state !== 'error' && e.status.state !== 'unsupported-host' ? [{ id, plugin: e.plugin }] : []
    )
  }

  resolve(manifest: Pick<GameManifest, 'builds'>): RunPlan {
    return resolveRun(manifest, this.list(), this.opts.host.os, this.opts.host.arch)
  }

  /** How the build's setup runs here; null when it has none for this host. */
  resolveSetup(build: GameBuild, field: 'setup' | 'update' = 'setup'): RunPlan | null {
    return resolveSetup(build, this.list(), this.opts.host.os, this.opts.host.arch, field)
  }

  /** Context for a plugin; `overrides` are per-game option values for one launch. */
  context(id: string, overrides?: Record<string, SettingsValue>): PluginContext {
    const settings = () => this.opts.appSettings()
    const config = () => this.config(id, overrides) ?? {}
    return {
      get settings() {
        return settings()
      },
      get config() {
        return config()
      },
      configOf: (other) => this.config(other),
      host: this.opts.host,
      dataDir: this.opts.storage.path('plugin-data', safeSegment(id)),
      fetch: this.opts.fetch ?? (() => Promise.reject(new Error('No network access'))),
      log: (m) => console.warn(`[plugin ${id}] ${m}`)
    }
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    if (!this.get(id)) throw new Error(`Plugin ${id} is not installed`)
    if (id === NATIVE_PLUGIN_ID && !enabled) throw new Error('The native plugin cannot be disabled')
    const stored = structuredClone(this.opts.stored())
    stored[id] = { ...stored[id], enabled }
    await this.opts.save(stored)
    await this.refresh(id)
  }

  /** Applies dotted-key changes to a plugin's options, checked against its schema. */
  async updateConfig(id: string, patch: Record<string, unknown>): Promise<void> {
    const p = this.get(id)
    if (!p) throw new Error(`Plugin ${id} is not installed`)
    const stored = structuredClone(this.opts.stored())
    stored[id] = { ...stored[id], config: applyPatch(p.descriptor.settings, stored[id]?.config ?? {}, patch) }
    await this.opts.save(stored)
    await this.refresh(id)
  }

  /**
   * Installs an external plugin from a folder holding plugin.json, or from a plugin.json file.
   * An installed plugin with the same id is replaced (an update); its settings are kept.
   */
  async installFrom(path: string): Promise<PluginInfo> {
    const st = await stat(path).catch(() => null)
    if (!st) throw new Error(`Not found: ${path}`)
    const file = st.isDirectory() ? join(path, PLUGIN_FILE) : path
    if (!st.isDirectory() && basename(path).toLowerCase() !== PLUGIN_FILE && !/\.json$/i.test(path)) throw new Error('Choose a plugin folder or its plugin.json')
    const parsed = parsePluginFile(JSON.parse(await readFile(file, 'utf8').catch(() => {
      throw new Error(`No ${PLUGIN_FILE} in ${path}`)
    })))
    if (this.entries.get(parsed.id)?.kind === 'builtin') throw new Error(`"${parsed.id}" is a built-in plugin`)
    const target = join(this.dir, safeSegment(parsed.id))
    const staging = `${target}.installing`
    await rm(staging, { recursive: true, force: true })
    await mkdir(this.dir, { recursive: true })
    if (st.isDirectory()) await cp(path, staging, { recursive: true })
    else {
      await mkdir(staging, { recursive: true })
      await cp(path, join(staging, PLUGIN_FILE))
    }
    await rm(target, { recursive: true, force: true })
    await rename(staging, target)
    await this.load()
    return this.list().find((p) => p.id === parsed.id)!
  }

  /** Removes an external plugin; its stored settings are dropped too. */
  async remove(id: string): Promise<void> {
    const e = this.entries.get(id)
    if (!e) throw new Error(`Plugin ${id} is not installed`)
    if (e.kind === 'builtin') throw new Error('Built-in plugins cannot be removed; disable them instead')
    if (e.path) await rm(e.path, { recursive: true, force: true })
    const stored = structuredClone(this.opts.stored())
    delete stored[id]
    await this.opts.save(stored)
    await this.load()
  }
}
