import { mkdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ApiEvent, LaunchPlayApi } from '../../shared/api'
import { pickBuild, toPlatform } from '../../shared/builds'
import { makeArt, styleForTitle } from '../../shared/mock/art'
import { FRIENDS } from '../../shared/mock/fixtures'
import { detectKind, parseName, slugify } from '../../shared/naming'
import type { AppSettings, GameBuild, GameManifest, GameState, ImportCandidate, LibraryGame } from '../../shared/types'
import { Catalogs } from './catalogs'
import { copyInto, findExecutables, pathSize } from './fsutil'
import { buildFormat, installBuild } from './installer'
import { launchGame, type RunningGame } from './launcher'
import { cacheManifestMedia, mediaUrl } from './media'
import { fetchJson, type Fetcher } from './net'
import { defaultDirs, expandVars, type KnownDirs } from './paths'
import { parseManifest } from './schema'
import { loadSettings, saveSettings, type StoredSettings } from './settings'
import { safeSegment, Storage } from './storage'

/** What the backend needs from the app shell (Electron in production, stubs in tests). */
export interface Host {
  /** Show a file or folder in the system file manager. */
  reveal(path: string): void
  /** Open a file with its default app (used for installers). */
  openPath(path: string): Promise<void>
  /** Called when a game starts and when the last running game exits (e.g. to minimize the window). */
  onRunningChanged?(running: string[], settings: AppSettings): void
  /** Called on startup and after every settings change (theme, start at login). */
  applySettings?(settings: AppSettings): void
}

export interface DiskBackendOptions {
  /** Data folder (docs/storage.md). */
  dataDir: string
  platform: NodeJS.Platform
  arch?: string
  fetch: Fetcher
  host?: Host
  /** Folders for {home}, {appData}, {documents}. Default: the current user's. */
  dirs?: KnownDirs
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
  const dirs = opts.dirs ?? defaultDirs(opts.platform)
  const platform = toPlatform(opts.platform)
  const host: Host = opts.host ?? { reveal: () => {}, openPath: async () => {} }
  const games = new Map<string, LibraryGame>()
  const pendingAdds = new Map<string, Promise<LibraryGame>>()
  const running = new Map<string, RunningGame>()
  const installQueue: string[] = []
  const queued = new Map<string, { build: GameBuild; previous: GameState['install'] }>()
  const activeInstalls = new Set<string>()
  const listeners = new Set<(e: ApiEvent) => void>()
  let settings: StoredSettings

  const emit = (e: ApiEvent) => listeners.forEach((l) => l(e))
  const clone = (g: LibraryGame): LibraryGame => structuredClone(g)
  const fullSettings = (): AppSettings => structuredClone({ ...settings, catalogs: catalogs.list() })
  const must = (id: string) => {
    const g = games.get(id)
    if (!g) throw new Error(`Game ${id} is not in the library`)
    return g
  }
  const statePath = (id: string) => join(storage.gameDir(id), 'state.json')
  const buildOf = (g: LibraryGame): GameBuild | undefined => pickBuild(g.manifest, platform, opts.arch)
  const insideLibrary = (p: string) => resolve(p).startsWith(resolve(settings.libraryPath) + sep)

  async function saveIndex() {
    const index: LibraryIndex = [...games.values()].map((g) => ({ id: g.state.id, addedAt: g.state.addedAt }))
    await storage.writeJson(storage.path('library.json'), index)
  }

  async function saveState(g: LibraryGame) {
    await storage.writeJson(statePath(g.state.id), g.state)
    emit({ type: 'game-updated', game: clone(g) })
    return clone(g)
  }

  /** Marks an installed game as outdated when the manifest offers another version, and back. */
  function reconcileUpdate(g: LibraryGame) {
    const st = g.state.install
    const build = buildOf(g)
    if (!build || g.state.manifestUrl === 'local:') return
    if (st.kind === 'installed' && build.version !== st.version) g.state.install = { ...st, kind: 'update-available', latest: build.version }
    else if (st.kind === 'update-available' && build.version === st.version) {
      const { latest: _latest, ...rest } = st
      g.state.install = { ...rest, kind: 'installed' }
    }
  }

  async function load() {
    settings = await loadSettings(storage, dirs.home)
    await catalogs.load()
    // Directories are the source of truth; library.json only keeps the order.
    const index = (await storage.readJson<LibraryIndex>(storage.path('library.json'))) ?? []
    const order = new Map(index.map((e, i) => [e.id, i]))
    const loaded: LibraryGame[] = []
    for (const dir of await storage.list(storage.path('games'))) {
      const manifest = await storage.readJson<GameManifest>(join(storage.path('games', dir), 'manifest.json'))
      const state = await storage.readJson<GameState>(join(storage.path('games', dir), 'state.json'))
      if (!manifest || !state) continue
      // An install interrupted by quitting the app starts over.
      if (state.install.kind === 'installing') state.install = { kind: 'not-installed' }
      loaded.push({ manifest, state })
    }
    loaded.sort((a, b) => (order.get(a.state.id) ?? 1e9) - (order.get(b.state.id) ?? 1e9) || a.state.addedAt.localeCompare(b.state.addedAt))
    for (const g of loaded) {
      reconcileUpdate(g)
      games.set(g.state.id, g)
    }
    host.applySettings?.(fullSettings())
  }

  /* ───────────── Catalog manifests ───────────── */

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
        reconcileUpdate(g)
        await saveState(g)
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

  async function addFromCatalog(catalogId: string, gameId: string): Promise<LibraryGame> {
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
  }

  /* ───────────── Install queue ───────────── */

  function queueInstall(id: string, build: GameBuild) {
    const g = must(id)
    if (g.state.install.kind === 'installing') return
    const previous = g.state.install
    g.state.install = { kind: 'installing', progress: 0 }
    void saveState(g)
    queued.set(id, { build, previous })
    installQueue.push(id)
    pumpInstalls()
  }

  function pumpInstalls() {
    while (activeInstalls.size < Math.max(1, settings.downloads.maxConcurrent) && installQueue.length) {
      const id = installQueue.shift()!
      const job = queued.get(id)
      queued.delete(id)
      if (!job || !games.has(id)) continue
      activeInstalls.add(id)
      void runInstall(id, job.build, job.previous).finally(() => {
        activeInstalls.delete(id)
        pumpInstalls()
      })
    }
  }

  async function runInstall(id: string, build: GameBuild, previous: GameState['install']) {
    const g = must(id)
    const installDir = join(settings.libraryPath, safeSegment(id))
    let lastEmit = 0
    try {
      await mkdir(settings.libraryPath, { recursive: true })
      await installBuild({
        fetcher: opts.fetch,
        build,
        downloadsDir: storage.path('downloads'),
        installDir,
        limitBps: settings.downloads.limitKbps ? settings.downloads.limitKbps * 1024 : null,
        onProgress({ progress, bytesPerSec }) {
          g.state.install = { kind: 'installing', progress, bytesPerSec }
          const now = Date.now()
          if (now - lastEmit > 250) {
            lastEmit = now
            emit({ type: 'game-updated', game: clone(g) })
          }
        }
      })
      g.state.install = { kind: 'installed', version: build.version, path: installDir, sizeBytes: await pathSize(installDir), installedAt: new Date().toISOString() }
      await saveState(g)
      emit({ type: 'install-finished', id })
    } catch (e) {
      g.state.install = previous
      await saveState(g)
      emit({ type: 'install-finished', id, error: (e as Error).message })
    }
  }

  /* ───────────── Launch ───────────── */

  function runningChanged() {
    const ids = [...running.keys()]
    emit({ type: 'running-changed', running: ids })
    host.onRunningChanged?.(ids, fullSettings())
  }

  async function launch(id: string): Promise<LibraryGame> {
    const g = must(id)
    const st = g.state.install
    if (st.kind !== 'installed' && st.kind !== 'update-available') throw new Error(`${g.manifest.title} is not installed`)
    if (running.has(id)) throw new Error(`${g.manifest.title} is already running`)
    const build = buildOf(g) ?? g.manifest.builds[0]
    if (!build) throw new Error(`No build of ${g.manifest.title} for this system`)
    const vars = { ...dirs, installDir: st.path }
    const proc = await launchGame({
      installDir: st.path,
      executable: build.executable,
      args: build.args?.map((a) => expandVars(a, vars)),
      platform: opts.platform
    })
    running.set(id, proc)
    runningChanged()
    g.state.lastPlayedAt = new Date(proc.startedAt).toISOString()
    const result = await saveState(g)
    void proc.exited.then(async ({ durationMs }) => {
      running.delete(id)
      runningChanged()
      const cur = games.get(id)
      if (!cur) return
      cur.state.playtimeMinutes += Math.round(durationMs / 60_000)
      cur.state.lastPlayedAt = new Date().toISOString()
      await saveState(cur)
    })
    return result
  }

  /* ───────────── Import from disk ───────────── */

  async function inspect(path: string, hint?: { name: string; sizeBytes?: number; isDirectory?: boolean }): Promise<ImportCandidate> {
    let st
    try {
      st = await stat(path)
    } catch {
      throw new Error(`Not found: ${path}`)
    }
    const name = basename(path) || hint?.name || path
    const isDir = st.isDirectory() && !/\.app$/i.test(name)
    const kind = detectKind(name, isDir)
    const { title, version } = parseName(name, kind === 'folder')
    const slug = slugify(title)
    let catalogMatch: ImportCandidate['catalogMatch']
    for (const c of catalogs.list()) {
      const entry = catalogs.get(c.id)?.games.find((e) => (e.title && slugify(e.title) === slug) || e.id.split('.').pop() === slug)
      if (entry) {
        catalogMatch = { catalogId: c.id, entry }
        break
      }
    }
    const id = catalogMatch?.entry.id ?? `local.${slug}`
    const executables = kind === 'folder' ? await findExecutables(path, opts.platform) : kind === 'archive' ? [] : [name]
    return {
      path,
      name,
      kind,
      sizeBytes: await pathSize(path),
      executables,
      suggested: { id, title: catalogMatch?.entry.title ?? title, version },
      catalogMatch,
      existingBackups: (await storage.list(storage.path('saves', safeSegment(id)))).length
    }
  }

  function uniqueLocalId(base: string) {
    let id = base
    for (let i = 2; games.has(id); i++) id = `${base}-${i}`
    return id
  }

  /** Writes a poster given as a data URL or a local file path; returns its lp-media URL. */
  async function writeImage(gameId: string, name: string, src: string): Promise<string> {
    const dir = join(storage.gameDir(gameId), 'media')
    await mkdir(dir, { recursive: true })
    const m = src.match(/^data:image\/([a-z0-9.+-]+)((?:;[^,]*)?),(.*)$/is)
    if (m) {
      const ext = m[1].toLowerCase() === 'svg+xml' ? 'svg' : m[1].toLowerCase().replace('jpeg', 'jpg')
      const data = m[2].includes(';base64') ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8')
      const file = join(dir, `${name}.${ext}`)
      await writeFile(file, data)
      return mediaUrl(storage, file)
    }
    const file = join(dir, `${name}${(src.match(/\.(jpe?g|png|webp|gif|svg)$/i)?.[0] ?? '.jpg').toLowerCase()}`)
    await copyInto(src, file)
    return mediaUrl(storage, file)
  }

  /** Copies or unpacks the imported files into the library folder, or registers them in place. */
  async function installFromDisk(g: LibraryGame, req: { path: string; kind: ImportCandidate['kind']; mode: 'copy' | 'in-place'; executable: string; version: string }) {
    const id = g.state.id
    const now = new Date().toISOString()
    if (req.kind === 'installer') {
      await host.openPath(req.path)
      throw new Error('Installers run outside LaunchPlay: finish the installer, then add the installed game folder')
    }
    if (req.mode === 'in-place' && (req.kind === 'folder' || req.kind === 'app-bundle')) {
      const path = req.kind === 'app-bundle' ? dirname(req.path) : req.path
      const executable = req.kind === 'app-bundle' ? basename(req.path) : req.executable
      setLocalBuild(g, req, executable)
      g.state.install = { kind: 'installed', version: req.version || '1.0', path, sizeBytes: await pathSize(req.path), installedAt: now }
      return
    }
    const installDir = join(settings.libraryPath, safeSegment(id))
    g.state.install = { kind: 'installing', progress: 0.1 }
    emit({ type: 'game-updated', game: clone(g) })
    if (req.kind === 'archive') {
      buildFormat(req.path) // rejects 7z/rar early
      const build: GameBuild = { platform, version: req.version || '1.0', url: pathToFileURL(req.path).href, sizeBytes: 0, executable: req.executable || '.' }
      await installBuild({
        fetcher: opts.fetch,
        build,
        downloadsDir: storage.path('downloads'),
        installDir,
        onProgress: ({ progress }) => {
          g.state.install = { kind: 'installing', progress }
          emit({ type: 'game-updated', game: clone(g) })
        }
      })
      const executable = req.executable || (await findExecutables(installDir, opts.platform))[0]
      if (!executable) throw new Error('No executable found in the archive')
      setLocalBuild(g, req, executable)
    } else {
      // Folder, single executable or .app bundle: copy as is.
      await mkdir(installDir, { recursive: true })
      const target = req.kind === 'folder' ? installDir : join(installDir, basename(req.path))
      await copyInto(req.path, target)
      setLocalBuild(g, req, req.kind === 'folder' ? req.executable : basename(req.path))
    }
    g.state.install = { kind: 'installed', version: req.version || '1.0', path: installDir, sizeBytes: await pathSize(installDir), installedAt: now }
  }

  /** Imported games describe their files with a local build entry. */
  function setLocalBuild(g: LibraryGame, req: { path: string; version: string }, executable: string) {
    if (g.state.manifestUrl !== 'local:') return
    g.manifest.builds = [{ platform, version: req.version || '1.0', url: pathToFileURL(req.path).href, sizeBytes: 0, executable }]
  }

  /* ───────────── API ───────────── */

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
      const g = must(id)
      if (g.state.install.kind === 'installing') throw new Error(`${g.manifest.title} is being installed`)
      games.delete(id)
      // Save backups (saves/<id>/) are kept on purpose; see docs/storage.md.
      await storage.remove(storage.gameDir(id))
      await saveIndex()
      emit({ type: 'library-changed' })
    },

    async install(id) {
      const g = must(id)
      if (g.state.install.kind === 'installing') return clone(g)
      const build = buildOf(g)
      if (!build) throw new Error(`No build of ${g.manifest.title} for this system`)
      buildFormat(new URL(build.url).pathname)
      queueInstall(id, build)
      return clone(g)
    },
    async uninstall(id) {
      const g = must(id)
      const st = g.state.install
      if (running.has(id)) throw new Error(`${g.manifest.title} is running`)
      if (st.kind === 'installed' || st.kind === 'update-available') {
        // Never delete files outside the library folder (games registered in place).
        if (insideLibrary(st.path)) await storage.remove(st.path)
      }
      g.state.install = { kind: 'not-installed' }
      return saveState(g)
    },
    launch,
    async revealInFolder(id) {
      const st = must(id).state.install
      if (st.kind === 'installed' || st.kind === 'update-available') host.reveal(st.path)
    },

    inspectImport: inspect,
    async importGame(req) {
      let g: LibraryGame
      const now = new Date().toISOString()
      if (req.useCatalog) {
        g = games.get(req.useCatalog.gameId) ?? (await addFromCatalog(req.useCatalog.catalogId, req.useCatalog.gameId))
        g = must(g.state.id)
      } else {
        const id = uniqueLocalId(`local.${slugify(req.title)}`)
        const { style, seed } = styleForTitle(req.title)
        const manifest: GameManifest = {
          schema: 'launchplay.game/v1',
          id,
          title: req.title,
          description: '',
          developer: req.developer,
          genres: req.genres,
          media: {
            poster: await writeImage(id, 'poster', req.poster ?? makeArt(style, 'poster', seed, req.title)),
            hero: await writeImage(id, 'hero', makeArt(style, 'hero', seed)),
            screenshots: [],
            accentColor: `hsl(${style.hue}, 70%, 50%)`
          },
          builds: []
        }
        g = { manifest, state: { id, catalogId: null, manifestUrl: 'local:', addedAt: now, favorite: false, playtimeMinutes: 0, install: { kind: 'not-installed' } } }
        games.set(id, g)
      }
      g.state.favorite = req.favorite || g.state.favorite
      g.state.importedFrom = { path: req.path, kind: req.kind, importedAt: now }
      try {
        await installFromDisk(g, req)
      } catch (e) {
        if (g.state.manifestUrl === 'local:') {
          games.delete(g.state.id)
          await storage.remove(storage.gameDir(g.state.id))
          emit({ type: 'library-changed' })
        } else {
          g.state.install = { kind: 'not-installed' }
          await saveState(g)
        }
        throw e
      }
      await storage.writeJson(join(storage.gameDir(g.state.id), 'manifest.json'), g.manifest)
      await storage.writeJson(statePath(g.state.id), g.state)
      await saveIndex()
      emit({ type: 'library-changed' })
      return clone(g)
    },
    async pickImportPath() {
      return null // handled by the Electron main process
    },
    async pickFolder() {
      return null // handled by the Electron main process
    },
    async revealPath(path) {
      host.reveal(path)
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
    addFromCatalog,

    async getSettings() {
      return fullSettings()
    },
    async updateSettings(patch) {
      const { catalogs: _ignored, dataPath: _fixed, ...rest } = patch
      settings = { ...settings, ...rest }
      await saveSettings(storage, settings)
      const s = fullSettings()
      host.applySettings?.(s)
      emit({ type: 'settings-changed', settings: s })
      return s
    },
    async setTheme(theme) {
      await api.updateSettings({ theme })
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
