import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ApiEvent, LaunchPlayApi } from '../../shared/api'
import { FRIENDS } from '../../shared/mock/fixtures'
import type { AppSettings, GameManifest, GameState, LibraryGame } from '../../shared/types'
import { Catalogs } from './catalogs'
import { cacheManifestMedia } from './media'
import { fetchJson, type Fetcher } from './net'
import { parseManifest } from './schema'
import { Storage } from './storage'

export interface DiskBackendOptions {
  /** Data folder (docs/storage.md). */
  dataDir: string
  platform: NodeJS.Platform
  fetch: Fetcher
  /** Re-sync catalogs older than this on startup. Default: 1 hour. */
  syncAfterMs?: number
}

export type DiskBackend = LaunchPlayApi & {
  /** Loads the data folder. Must be awaited before the first API call. */
  ready: Promise<void>
}

/** Index of the library: insertion order and fast startup (library.json). */
type LibraryIndex = { id: string; addedAt: string }[]

const notYet = (what: string) => async (): Promise<never> => {
  throw new Error(`${what} is not available yet`)
}

/**
 * Disk-backed implementation of LaunchPlayApi. Everything lives as plain files under
 * the data folder; see docs/storage.md for the layout.
 */
export function createDiskBackend(opts: DiskBackendOptions): DiskBackend {
  const storage = new Storage(opts.dataDir)
  const catalogs = new Catalogs(storage, opts.fetch)
  const games = new Map<string, LibraryGame>()
  const pendingAdds = new Map<string, Promise<LibraryGame>>()
  const listeners = new Set<(e: ApiEvent) => void>()

  let settings: AppSettings = {
    theme: 'system',
    language: 'ru',
    libraryPath: join(homedir(), 'Games', 'LaunchPlay'),
    dataPath: storage.root,
    catalogs: [],
    saves: { backupBeforeUninstall: true, autoBackupAfterSession: true, restoreOnInstall: 'ask', keepBackups: 10 },
    launch: { minimizeOnLaunch: true, closeToTray: false, startAtLogin: false },
    downloads: { maxConcurrent: 2, limitKbps: null },
    social: { displayName: '', shareLibraryWithFriends: false }
  }

  const emit = (e: ApiEvent) => listeners.forEach((l) => l(e))
  const clone = (g: LibraryGame): LibraryGame => structuredClone(g)
  const must = (id: string) => {
    const g = games.get(id)
    if (!g) throw new Error(`Game ${id} is not in the library`)
    return g
  }
  const statePath = (id: string) => join(storage.gameDir(id), 'state.json')

  async function saveIndex() {
    const index: LibraryIndex = [...games.values()].map((g) => ({ id: g.state.id, addedAt: g.state.addedAt }))
    await storage.writeJson(storage.path('library.json'), index)
  }

  async function saveState(g: LibraryGame) {
    await storage.writeJson(statePath(g.state.id), g.state)
    emit({ type: 'game-updated', game: clone(g) })
    return clone(g)
  }

  async function load() {
    await catalogs.load()
    // Directories are the source of truth; library.json only keeps the order.
    const index = (await storage.readJson<LibraryIndex>(storage.path('library.json'))) ?? []
    const dirs = await storage.list(storage.path('games'))
    const order = new Map(index.map((e, i) => [e.id, i]))
    const loaded: LibraryGame[] = []
    for (const dir of dirs) {
      const manifest = await storage.readJson<GameManifest>(join(storage.path('games', dir), 'manifest.json'))
      const state = await storage.readJson<GameState>(join(storage.path('games', dir), 'state.json'))
      if (!manifest || !state) continue
      loaded.push({ manifest, state })
    }
    loaded.sort((a, b) => (order.get(a.state.id) ?? 1e9) - (order.get(b.state.id) ?? 1e9) || a.state.addedAt.localeCompare(b.state.addedAt))
    for (const g of loaded) games.set(g.state.id, g)
  }

  /** Fetches a manifest, caches its media and writes manifest.source.json + manifest.json. */
  async function fetchAndStoreManifest(url: string, expectedId: string): Promise<GameManifest> {
    const raw = await fetchJson(opts.fetch, url)
    const parsed = parseManifest(raw, url)
    if (parsed.id !== expectedId) throw new Error(`Manifest id "${parsed.id}" does not match catalog entry "${expectedId}"`)
    const dir = storage.gameDir(expectedId)
    const manifest = await cacheManifestMedia(storage, opts.fetch, parsed)
    await storage.writeJson(join(dir, 'manifest.source.json'), raw)
    await storage.writeJson(join(dir, 'manifest.json'), manifest)
    return manifest
  }

  /** Refreshes library games that came from a catalog whose manifest changed upstream. */
  async function refreshGamesFrom(catalogId: string) {
    for (const g of [...games.values()].filter((x) => x.state.catalogId === catalogId)) {
      try {
        const raw = await fetchJson(opts.fetch, g.state.manifestUrl)
        const prev = await storage.readJson(join(storage.gameDir(g.state.id), 'manifest.source.json'))
        if (JSON.stringify(prev) === JSON.stringify(raw)) continue
        g.manifest = await fetchAndStoreManifest(g.state.manifestUrl, g.state.id)
        emit({ type: 'game-updated', game: clone(g) })
      } catch (e) {
        console.warn(`[library] refresh ${g.state.id}: ${(e as Error).message}`)
      }
    }
  }

  async function sync(id: string) {
    const src = await catalogs.sync(id, () => emit({ type: 'catalogs-changed' }))
    emit({ type: 'catalogs-changed' })
    if (src.status === 'ok') void refreshGamesFrom(id)
    return src
  }

  const ready = load().then(() => {
    // Background refresh of stale catalogs; the UI works from the cached copies meanwhile.
    const maxAge = opts.syncAfterMs ?? 60 * 60 * 1000
    for (const c of catalogs.list())
      if (c.enabled && (!c.lastSyncedAt || Date.now() - Date.parse(c.lastSyncedAt) > maxAge)) void sync(c.id)
  })

  const api: DiskBackend = {
    ready,

    async listGames() {
      return [...games.values()].map(clone)
    },
    async getGame(id) {
      const g = games.get(id)
      return g ? clone(g) : null
    },
    async setFavorite(id, favorite) {
      const g = must(id)
      g.state.favorite = favorite
      return saveState(g)
    },
    async setHidden(id, hidden) {
      const g = must(id)
      g.state.hidden = hidden
      return saveState(g)
    },
    async removeFromLibrary(id) {
      must(id)
      games.delete(id)
      // Save backups (saves/<id>/) are kept on purpose; see docs/storage.md.
      await storage.remove(storage.gameDir(id))
      await saveIndex()
      emit({ type: 'library-changed' })
    },

    install: notYet('Installing'),
    uninstall: notYet('Uninstalling'),
    launch: notYet('Launching'),
    revealInFolder: notYet('Reveal in folder'),
    inspectImport: notYet('Importing from disk'),
    importGame: notYet('Importing from disk'),
    async pickImportPath() {
      return null
    },

    async listSaveBackups() {
      return []
    },
    backupSaves: notYet('Save backups'),
    restoreSaves: notYet('Save backups'),
    deleteSaveBackup: notYet('Save backups'),

    async listCatalogs() {
      return catalogs.list()
    },
    async addCatalog(url) {
      const src = await catalogs.add(url)
      emit({ type: 'catalogs-changed' })
      return src
    },
    syncCatalog: sync,
    async removeCatalog(id) {
      await catalogs.remove(id)
      emit({ type: 'catalogs-changed' })
    },
    async getCatalog(id) {
      return catalogs.get(id)
    },
    async addFromCatalog(catalogId, gameId) {
      const existing = games.get(gameId)
      if (existing) return clone(existing)
      const pending = pendingAdds.get(gameId)
      if (pending) return pending
      const entry = catalogs.entry(catalogId, gameId)
      if (!entry) throw new Error(`Game ${gameId} is not in catalog ${catalogId}`)
      const p = (async () => {
        try {
          const manifest = await fetchAndStoreManifest(entry.manifest, gameId)
          const state: GameState = {
            id: gameId,
            catalogId,
            manifestUrl: entry.manifest,
            addedAt: new Date().toISOString(),
            favorite: false,
            playtimeMinutes: 0,
            install: { kind: 'not-installed' }
          }
          await storage.writeJson(statePath(gameId), state)
          const g = { manifest, state }
          games.set(gameId, g)
          await saveIndex()
          emit({ type: 'library-changed' })
          return clone(g)
        } catch (e) {
          if (!games.has(gameId)) await storage.remove(storage.gameDir(gameId))
          throw e
        } finally {
          pendingAdds.delete(gameId)
        }
      })()
      pendingAdds.set(gameId, p)
      return p
    },

    async getSettings() {
      return structuredClone({ ...settings, catalogs: catalogs.list() })
    },
    async updateSettings(patch) {
      settings = { ...settings, ...patch }
      const s = await api.getSettings()
      emit({ type: 'settings-changed', settings: s })
      return s
    },
    async setTheme(theme) {
      settings = { ...settings, theme }
    },

    async listFriends() {
      // P2P is not built yet: the Friends page shows a labelled preview.
      return structuredClone(FRIENDS)
    },
    async platform() {
      return opts.platform
    },
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  return api
}
