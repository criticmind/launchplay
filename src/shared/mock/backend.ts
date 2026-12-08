import type { ApiEvent, LaunchPlayApi } from '../api'
import type { AppSettings, CatalogSource, GameManifest, GameState, ImportCandidate, ImportKind, LibraryGame, SaveBackup } from '../types'
import { makeArt, styleForTitle } from './art'
import { CATALOG_SOURCES, DEFAULT_SETTINGS, FRIENDS, MANIFESTS, SAVE_BACKUPS, STATES, catalogFor } from './fixtures'

/**
 * In-memory backend with simulated installs. Implements the same API the real
 * main-process backend will (disk storage, downloads, child processes).
 * Used by main in Electron and directly by the renderer in a plain browser.
 */
export function createMockBackend(platform: NodeJS.Platform | 'web'): LaunchPlayApi {
  const states = new Map<string, GameState>(STATES.map((s) => [s.id, structuredClone(s)]))
  // Manifests known locally: catalog ones plus manifests built for imported games.
  const manifests = new Map<string, GameManifest>(MANIFESTS.map((m) => [m.id, m]))
  let backups: SaveBackup[] = structuredClone(SAVE_BACKUPS)
  let settings: AppSettings = structuredClone(DEFAULT_SETTINGS)
  let catalogs: CatalogSource[] = structuredClone(CATALOG_SOURCES)
  const listeners = new Set<(e: ApiEvent) => void>()
  const timers = new Map<string, ReturnType<typeof setInterval>>()

  const emit = (e: ApiEvent) => listeners.forEach((l) => l(e))
  const toGame = (s: GameState): LibraryGame => ({ manifest: manifests.get(s.id)!, state: structuredClone(s) })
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

  function uniqueId(base: string) {
    let id = base
    for (let i = 2; manifests.has(id); i++) id = `${base}-${i}`
    return id
  }

  function inspect(path: string, hint?: { name: string; sizeBytes?: number; isDirectory?: boolean }): ImportCandidate {
    const name = hint?.name ?? path.split(/[\\/]/).filter(Boolean).pop() ?? path
    const kind = detectKind(name, hint?.isDirectory)
    const { title, version } = parseName(name)
    const slug = slugify(title)
    // Look for the same game in connected catalogs (mock: match by title).
    let catalogMatch: ImportCandidate['catalogMatch']
    for (const c of catalogs) {
      const entry = catalogFor(c).games.find((g) => g.title && slugify(g.title) === slug)
      if (entry) {
        catalogMatch = { catalogId: c.id, entry }
        break
      }
    }
    const id = catalogMatch?.entry.id ?? `local.${slug}`
    const exeBase = title.replace(/\s+/g, '')
    const executables =
      kind === 'executable' || kind === 'installer' || kind === 'app-bundle'
        ? [name]
        : currentPlatform() === 'macos'
          ? [`${title}.app`, `bin/${exeBase}`]
          : currentPlatform() === 'windows'
            ? [`${exeBase}.exe`, `${exeBase}-Launcher.exe`, 'tools/CrashReporter.exe']
            : [slug, `${slug}.sh`, `${slug}.x86_64`]
    return {
      path,
      name,
      kind,
      // The browser mock only sees tiny test files; fake a realistic size there.
      sizeBytes: (platform !== 'web' && hint?.sizeBytes) || Math.round((0.5 + (hashStr(name) % 120) / 10) * 1024 ** 3),
      executables,
      suggested: { id, title: catalogMatch?.entry.title ?? title, version, developer: catalogMatch ? manifests.get(catalogMatch.entry.id)?.developer : undefined },
      catalogMatch,
      existingBackups: backups.filter((b) => b.gameId === id).length
    }
  }

  function currentPlatform(): 'macos' | 'windows' | 'linux' {
    const p = platform === 'web' ? (typeof navigator !== 'undefined' ? navigator.platform.toLowerCase() : '') : platform
    return p.startsWith('win') ? 'windows' : p.startsWith('darwin') || p.startsWith('mac') ? 'macos' : 'linux'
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

    async inspectImport(path, hint) {
      await delay(500)
      return inspect(path, hint)
    },
    async importGame(req) {
      await delay(300)
      if (req.useCatalog) {
        await api.addFromCatalog(req.useCatalog.catalogId, req.useCatalog.gameId)
        const s = must(req.useCatalog.gameId)
        s.favorite = req.favorite
        const now = new Date().toISOString()
        s.importedFrom = { path: req.path, kind: req.kind, importedAt: now }
        if (req.mode === 'in-place') {
          const b = manifests.get(s.id)!.builds[0]
          s.install = { kind: 'installed', version: req.version || b.version, path: req.path, sizeBytes: (await inspect(req.path)).sizeBytes, installedAt: now }
        } else {
          s.install = { kind: 'installing', progress: 0 }
          runInstall(s.id)
        }
        return changed(s)
      }
      const id = uniqueId(`local.${slugify(req.title)}`)
      const { style, seed: h } = styleForTitle(req.title)
      const platform = currentPlatform()
      const size = (await inspect(req.path)).sizeBytes
      const manifest: GameManifest = {
        schema: 'launchplay.game/v1',
        id,
        title: req.title,
        description: 'Игра добавлена с диска. Описание можно дополнить позже.',
        developer: req.developer || 'Неизвестный разработчик',
        genres: req.genres,
        media: {
          poster: req.poster ?? makeArt(style, 'poster', h, req.title),
          hero: makeArt(style, 'hero', h),
          screenshots: [],
          accentColor: `hsl(${style.hue}, 70%, 50%)`
        },
        builds: [{ platform, version: req.version || '1.0', url: `file://${req.path}`, sizeBytes: size, executable: req.executable }]
      }
      manifests.set(id, manifest)
      const now = new Date().toISOString()
      const s: GameState = {
        id,
        catalogId: null,
        manifestUrl: 'local:',
        importedFrom: { path: req.path, kind: req.kind, importedAt: now },
        addedAt: now,
        favorite: req.favorite,
        playtimeMinutes: 0,
        install:
          req.mode === 'in-place'
            ? { kind: 'installed', version: manifest.builds[0].version, path: req.path, sizeBytes: size, installedAt: now }
            : { kind: 'installing', progress: 0 }
      }
      states.set(id, s)
      if (s.install.kind === 'installing') runInstall(id)
      emit({ type: 'library-changed' })
      return toGame(s)
    },
    async pickImportPath(kind) {
      // No native dialog in the browser mock: pretend the user picked a sample.
      await delay(200)
      return kind === 'folder' ? '~/Games/Portable/Moonlit Harbor' : '~/Downloads/rune-miners-v0.4.1-win64.zip'
    },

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
    async syncCatalog(id) {
      await delay(500)
      const src = catalogs.find((c) => c.id === id)
      if (!src) throw new Error(`Unknown catalog ${id}`)
      src.lastSyncedAt = new Date().toISOString()
      emit({ type: 'catalogs-changed' })
      return structuredClone(src)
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

const ARCHIVE = /\.(zip|7z|rar|tar|tgz|tar\.gz|tar\.xz)$/i
const INSTALLER = /\.(msi|dmg|pkg|deb|rpm)$/i
const EXECUTABLE = /\.(exe|appimage|sh|x86_64|bat)$/i

export function detectKind(name: string, isDirectory?: boolean): ImportKind {
  if (/\.app$/i.test(name)) return 'app-bundle'
  if (ARCHIVE.test(name)) return 'archive'
  if (INSTALLER.test(name)) return 'installer'
  if (EXECUTABLE.test(name)) return 'executable'
  if (isDirectory || !/\.[a-z0-9]{1,5}$/i.test(name)) return 'folder'
  return 'executable'
}

/** "rune-miners-v0.4.1-win64.zip" -> { title: "Rune Miners", version: "0.4.1" } */
export function parseName(name: string): { title: string; version?: string } {
  let base = name.replace(/\.(tar\.gz|tar\.xz|[a-z0-9]{1,8})$/i, '')
  const version = base.match(/v?(\d+(?:\.\d+){1,3})/i)?.[1]
  base = base
    .replace(/[-_ ]?v?\d+(\.\d+){1,3}.*/i, '')
    .replace(/[-_ ](win(32|64)?|windows|mac(os)?|osx|linux|x64|x86|arm64|setup|installer|portable)\b.*/i, '')
    .replace(/[-_.]+/g, ' ')
    .trim()
  const title = base.replace(/(^|\s)\S/g, (c) => c.toUpperCase()).replace(/([a-z])([A-Z])/g, '$1 $2') || name
  return { title, version }
}

export function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-|-$/g, '') || 'game'
}

function hashStr(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
