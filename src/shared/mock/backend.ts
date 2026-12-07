import type { ApiEvent, LaunchPlayApi } from '../api'
import type { AppSettings, CatalogSource, GameState, LibraryGame, SaveBackup } from '../types'
import { CATALOG_SOURCES, DEFAULT_SETTINGS, FRIENDS, MANIFESTS, SAVE_BACKUPS, STATES, catalogFor } from './fixtures'

/**
 * In-memory backend with simulated installs. Implements the same API the real
 * main-process backend will (disk storage, downloads, child processes).
 * Used by main in Electron and directly by the renderer in a plain browser.
 */
export function createMockBackend(platform: NodeJS.Platform | 'web'): LaunchPlayApi {
  const states = new Map<string, GameState>(STATES.map((s) => [s.id, structuredClone(s)]))
  let backups: SaveBackup[] = structuredClone(SAVE_BACKUPS)
  let settings: AppSettings = structuredClone(DEFAULT_SETTINGS)
  let catalogs: CatalogSource[] = structuredClone(CATALOG_SOURCES)
  const listeners = new Set<(e: ApiEvent) => void>()
  const timers = new Map<string, ReturnType<typeof setInterval>>()

  const emit = (e: ApiEvent) => listeners.forEach((l) => l(e))
  const toGame = (s: GameState): LibraryGame => ({ manifest: MANIFESTS.find((m) => m.id === s.id)!, state: structuredClone(s) })
  const must = (id: string) => {
    const s = states.get(id)
    if (!s) throw new Error(`Game ${id} is not in the library`)
    return s
  }
  const changed = (s: GameState) => {
    const game = toGame(s)
    emit({ type: 'game-updated', game })
    return game
  }
  const delay = (ms = 120) => new Promise((r) => setTimeout(r, ms))

  function runInstall(id: string) {
    if (timers.has(id)) return
    const t = setInterval(() => {
      const s = states.get(id)
      if (!s || s.install.kind !== 'installing') {
        clearInterval(t)
        timers.delete(id)
        return
      }
      const progress = Math.min(1, s.install.progress + 0.02 + Math.random() * 0.03)
      if (progress >= 1) {
        const build = toGame(s).manifest.builds[0]
        s.install = {
          kind: 'installed',
          version: build.version,
          path: `${settings.libraryPath}/${id}`,
          sizeBytes: build.sizeBytes,
          installedAt: new Date().toISOString()
        }
        clearInterval(t)
        timers.delete(id)
      } else {
        s.install = { kind: 'installing', progress, bytesPerSec: (30 + Math.random() * 25) * 1024 ** 2 }
      }
      changed(s)
    }, 400)
    timers.set(id, t)
  }

  // Resume installs that are "in progress" in the fixtures.
  for (const s of states.values()) if (s.install.kind === 'installing') runInstall(s.id)

  const api: LaunchPlayApi = {
    async listGames() {
      await delay(60)
      return [...states.values()].map(toGame)
    },
    async getGame(id) {
      const s = states.get(id)
      return s ? toGame(s) : null
    },
    async setFavorite(id, favorite) {
      const s = must(id)
      s.favorite = favorite
      return changed(s)
    },
    async setHidden(id, hidden) {
      const s = must(id)
      s.hidden = hidden
      return changed(s)
    },
    async removeFromLibrary(id) {
      states.delete(id)
      emit({ type: 'library-changed' })
    },

    async install(id) {
      const s = must(id)
      s.install = { kind: 'installing', progress: 0 }
      runInstall(id)
      return changed(s)
    },
    async uninstall(id, { backupSaves }) {
      const s = must(id)
      if (backupSaves) {
        const b = await api.backupSaves(id)
        b.reason = 'before-uninstall'
        backups = backups.map((x) => (x.id === b.id ? b : x))
      }
      await delay(400)
      s.install = { kind: 'not-installed' }
      return changed(s)
    },
    async launch(id) {
      const s = must(id)
      await delay(300)
      s.lastPlayedAt = new Date().toISOString()
      s.playtimeMinutes += 1
      return changed(s)
    },
    async revealInFolder() {},

    async listSaveBackups(id) {
      return backups.filter((b) => b.gameId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },
    async backupSaves(id, note) {
      const s = must(id)
      await delay(500)
      const version = s.install.kind === 'installed' || s.install.kind === 'update-available' ? s.install.version : undefined
      const b: SaveBackup = {
        id: `b-${Date.now()}`,
        gameId: id,
        createdAt: new Date().toISOString(),
        reason: 'manual',
        gameVersion: version,
        sizeBytes: Math.round(1_000_000 + Math.random() * 30_000_000),
        fileCount: 2 + Math.round(Math.random() * 8),
        note
      }
      backups = [b, ...backups]
      changed(s)
      return b
    },
    async restoreSaves(id) {
      must(id)
      await delay(600)
    },
    async deleteSaveBackup(id, backupId) {
      backups = backups.filter((b) => !(b.gameId === id && b.id === backupId))
      changed(must(id))
    },

    async listCatalogs() {
      return structuredClone(catalogs)
    },
    async addCatalog(url) {
      await delay(700)
      const name = (() => {
        try {
          return new URL(url).hostname
        } catch {
          return 'Новый каталог'
        }
      })()
      const src: CatalogSource = { id: `c-${Date.now()}`, url, name, enabled: true, lastSyncedAt: new Date().toISOString(), gameCount: 0, status: 'ok' }
      catalogs = [...catalogs, src]
      return src
    },
    async removeCatalog(id) {
      catalogs = catalogs.filter((c) => c.id !== id)
    },
    async getCatalog(id) {
      const src = catalogs.find((c) => c.id === id)
      return src ? catalogFor(src) : null
    },
    async addFromCatalog(catalogId, gameId) {
      const existing = states.get(gameId)
      if (existing) return toGame(existing)
      const s: GameState = {
        id: gameId,
        catalogId,
        manifestUrl: catalogFor(catalogs.find((c) => c.id === catalogId)!).games.find((g) => g.id === gameId)!.manifest,
        addedAt: new Date().toISOString(),
        favorite: false,
        playtimeMinutes: 0,
        install: { kind: 'not-installed' }
      }
      states.set(gameId, s)
      emit({ type: 'library-changed' })
      return toGame(s)
    },

    async getSettings() {
      return structuredClone({ ...settings, catalogs })
    },
    async updateSettings(patch) {
      settings = { ...settings, ...patch }
      emit({ type: 'settings-changed', settings })
      return structuredClone(settings)
    },
    async setTheme(theme) {
      settings = { ...settings, theme }
    },

    async listFriends() {
      return structuredClone(FRIENDS)
    },

    async platform() {
      return platform
    },

    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  return api
}
