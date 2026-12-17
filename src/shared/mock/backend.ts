import type { ApiEvent, LaunchPlayApi } from '../api'
import type { AppSettings, CatalogSource, GameManifest, GameState, ImportCandidate, Friend, FriendRequest, LibraryGame, LibraryShare, PeerIdentity, SaveBackup, SharedGame } from '../types'
import { detectKind, parseName, slugify } from '../naming'
import { resolveRun, type PluginInfo } from '../plugins'
import { applyPatch, resolveConfig } from '../settings-schema'
import { mockPlugins } from './plugins'
import { createMockUpdater } from './updates'
import { makeArt, styleForTitle } from './art'
import { applyMetadata, metadataSlug, rankCandidates, type MetadataCandidate } from '../metadata'
import { METADATA_PLUGIN_ID } from '../builtin-plugins'
import { importRecord } from '../library'
import { romPlatformByName } from '../roms'
import { parseDeepLink } from '../deeplink'
import { decodeShareText, encodeShareLink, peerColor, SHARE_SCHEMA, z32encode } from '../share'
import { CATALOG_SOURCES, DEFAULT_SETTINGS, FRIEND_REQUESTS, FRIENDS, MANIFESTS, SAVE_BACKUPS, STATES, catalogFor, catalogManifestUrl, retroCatalog } from './fixtures'

/**
 * In-memory backend with simulated installs. Implements the same API the real
 * main-process backend will (disk storage, downloads, child processes).
 * Used by main in Electron and directly by the renderer in a plain browser.
 */
export { detectKind, parseName, slugify }

export function createMockBackend(platform: NodeJS.Platform | 'web'): LaunchPlayApi {
  const states = new Map<string, GameState>(STATES.map((s) => [s.id, structuredClone(s)]))
  // Manifests known locally: catalog ones plus manifests built for imported games.
  const manifests = new Map<string, GameManifest>(MANIFESTS.map((m) => [m.id, m]))
  /** The game a mock link points to: the one named, or the first fixture game not in the library yet. */
  const linkedGameId = (id?: string) => id ?? MANIFESTS.find((m) => !states.has(m.id))?.id ?? MANIFESTS[0].id
  let backups: SaveBackup[] = structuredClone(SAVE_BACKUPS)
  let settings: AppSettings = structuredClone(DEFAULT_SETTINGS)
  // The mock answers metadata searches itself (mockMetadata); give the plugin a source to show.
  settings.plugins[METADATA_PLUGIN_ID] = { enabled: true, config: { sources: [MOCK_METADATA_SOURCE] } }
  let catalogs: CatalogSource[] = structuredClone(CATALOG_SOURCES)
  let friends: Friend[] = structuredClone(FRIENDS)
  let requests: FriendRequest[] = structuredClone(FRIEND_REQUESTS)
  const listeners = new Set<(e: ApiEvent) => void>()
  let openLinkTaken = false
  const timers = new Map<string, ReturnType<typeof setInterval>>()

  const emit = (e: ApiEvent) => listeners.forEach((l) => l(e))
  let plugins: PluginInfo[] = mockPlugins(currentPlatform())
  const pluginSettings = () => {
    const out: AppSettings['plugins'] = {}
    for (const p of plugins) out[p.id] = { enabled: p.enabled, config: resolveConfig(p.settings, settings.plugins[p.id]?.config) }
    return out
  }
  const fullSettings = (): AppSettings => structuredClone({ ...settings, catalogs, plugins: pluginSettings() })
  const pluginsChanged = (id?: string) => {
    emit({ type: 'plugins-changed', plugins: structuredClone(plugins) })
    emit({ type: 'settings-changed', settings: fullSettings() })
    emit({ type: 'library-changed' })
    return structuredClone(plugins.find((p) => p.id === id)!)
  }
  const mustPlugin = (id: string) => {
    const p = plugins.find((x) => x.id === id)
    if (!p) throw new Error(`Plugin ${id} is not installed`)
    return p
  }
  const toGame = (s: GameState): LibraryGame => {
    const manifest = manifests.get(s.id)!
    return { manifest, state: structuredClone(s), run: resolveRun(manifest, plugins, currentPlatform()) }
  }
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
      const from = s.install.from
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
        if (from) setTimeout(() => emit({ type: 'install-finished', id, update: { from, to: build.version } }))
      } else {
        s.install = { kind: 'installing', progress, bytesPerSec: (30 + Math.random() * 25) * 1024 ** 2, ...(from ? { from } : {}) }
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
    // The mock sees no file contents: ROMs are recognized by extension only.
    const romPlatform = hint?.isDirectory ? undefined : romPlatformByName(name)
    const kind = romPlatform ? 'rom' : detectKind(name, hint?.isDirectory)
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
      kind === 'executable' || kind === 'installer' || kind === 'app-bundle' || kind === 'rom'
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
      ...(romPlatform ? { platform: romPlatform } : {}),
      // The browser mock only sees tiny test files; fake a realistic size there.
      sizeBytes: (platform !== 'web' && hint?.sizeBytes) || Math.round((0.5 + (hashStr(name) % 120) / 10) * 1024 ** 3),
      executables,
      suggested: { id, title: catalogMatch?.entry.title ?? title, version, developer: catalogMatch ? manifests.get(catalogMatch.entry.id)?.developer : undefined },
      catalogMatch,
      existingBackups: backups.filter((b) => b.gameId === id).length
    }
  }

  function currentPlatform(): 'macos' | 'windows' | 'linux' {
    if (platform === 'web' && typeof navigator !== 'undefined') {
      const ua = navigator.userAgent
      return /Windows/i.test(ua) ? 'windows' : /Mac/i.test(ua) ? 'macos' : 'linux'
    }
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
      const run = toGame(s).run
      if (run && !run.ok) throw new Error('No plugin can run this game here')
      s.install = { kind: 'installing', progress: 0 }
      runInstall(id)
      return changed(s)
    },
    async checkGameUpdates(id) {
      await delay(900)
      const list = id ? [must(id)] : [...states.values()].filter((s) => s.install.kind === 'installed' || s.install.kind === 'update-available')
      return { checkedAt: new Date().toISOString(), checked: list.length, updates: list.filter((s) => s.install.kind === 'update-available').map((s) => s.id), failed: [] }
    },
    async updateGame(id) {
      const s = must(id)
      if (s.install.kind !== 'installed' && s.install.kind !== 'update-available') throw new Error('The game is not installed')
      s.install = { kind: 'installing', progress: 0, from: s.install.version }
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
        s.importedFrom = importRecord(req, now)
        if (req.mode === 'in-place') {
          const b = manifests.get(s.id)!.builds[0]
          s.install = { kind: 'installed', version: req.version || b.version, path: req.path, sizeBytes: (await inspect(req.path)).sizeBytes, installedAt: now }
        } else {
          s.install = { kind: 'installing', progress: 0 }
          runInstall(s.id)
        }
        return changed(s)
      }
      // A game uninstalled with "keep in library" gets its files back instead of a second entry.
      const kept = states.get(`local.${slugify(req.title)}`)
      if (kept?.manifestUrl === 'local:' && kept.install.kind === 'not-installed') {
        const now = new Date().toISOString()
        kept.importedFrom = importRecord(req, now)
        const b = manifests.get(kept.id)!
        b.builds = [{ platform: req.platform || currentPlatform(), version: req.version || '1.0', url: `file://${req.path}`, sizeBytes: 0, executable: req.executable }]
        if (kept.importedFrom.mode === 'in-place') kept.install = { kind: 'installed', version: req.version || '1.0', path: req.path, sizeBytes: (await inspect(req.path)).sizeBytes, installedAt: now }
        else {
          kept.install = { kind: 'installing', progress: 0 }
          runInstall(kept.id)
        }
        return changed(kept)
      }
      const id = uniqueId(`local.${slugify(req.title)}`)
      const { style, seed: h } = styleForTitle(req.title)
      const platform = req.platform || currentPlatform()
      const size = (await inspect(req.path)).sizeBytes
      const manifest: GameManifest = {
        schema: 'launchplay.game/v1',
        id,
        title: req.title,
        description: 'Added from disk. The description can be filled in later.',
        developer: req.developer || 'Unknown developer',
        genres: req.genres,
        media: {
          poster: req.poster ?? makeArt(style, 'poster', h, req.title),
          hero: makeArt(style, 'hero', h),
          screenshots: [],
          accentColor: `hsl(${style.hue}, 70%, 50%)`
        },
        builds: [{ platform, version: req.version || '1.0', url: `file://${req.path}`, sizeBytes: size, executable: req.executable }]
      }
      let picked: GameState['metadata']
      if (req.metadata) {
        const { candidate: c, fields, query } = req.metadata
        Object.assign(manifest, applyMetadata(manifest, c, fields), { title: req.title, developer: manifest.developer, genres: req.genres.length ? req.genres : c.genres ?? [] })
        if (req.poster) manifest.media.poster = req.poster
        picked = metadataLink(c, fields, query)
      }
      manifests.set(id, manifest)
      const now = new Date().toISOString()
      const s: GameState = {
        id,
        catalogId: null,
        manifestUrl: 'local:',
        importedFrom: importRecord(req, now),
        addedAt: now,
        favorite: req.favorite,
        playtimeMinutes: 0,
        ...(picked ? { metadata: picked } : {}),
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

    async pickFolder() {
      await delay(200)
      return '~/Games/LaunchPlay'
    },
    async pickFile() {
      await delay(200)
      return '/usr/local/bin/wine64'
    },
    async revealPath() {},

    async saveLocations(id) {
      const p = currentPlatform()
      return (manifests.get(id)?.saves ?? []).filter((s) => s.platform === p || s.platform === 'all').map((s) => s.path)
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
          return 'New catalog'
        }
      })()
      const src: CatalogSource = { id: `c-${Date.now()}`, url, kind: url.startsWith('file:') || url.startsWith('/') ? 'file' : 'remote', name, enabled: true, lastSyncedAt: new Date().toISOString(), gameCount: 0, status: 'ok' }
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
    async previewCatalogGame(catalogId, gameId) {
      await delay(300)
      const manifest = manifests.get(gameId)
      if (!manifest) throw new Error(`Game ${gameId} is not in catalog ${catalogId}`)
      return { catalogId, manifest: structuredClone(manifest), run: resolveRun(manifest, plugins, currentPlatform()), setup: false }
    },
    async previewCatalog(url) {
      await delay(400)
      const src = catalogs.find((c) => c.url === url)
      const catalog = src ? catalogFor(src) : retroCatalog()
      return { url, catalog, gameCount: catalog.games.length, ...(src ? { connectedId: src.id } : {}) }
    },
    async inspectLink(url) {
      await delay(600)
      if (!url.trim()) throw new Error('Paste a link to a game or a catalog')
      // The mock tells catalogs by name: anything with "catalog" in it is one, the rest is a game.
      if (/catalog/i.test(url)) {
        const catalog = retroCatalog()
        return { kind: 'catalog', preview: { url: url.trim(), catalog, gameCount: catalog.games.length } }
      }
      const link = { url: url.trim() }
      return { kind: 'game', link, preview: await api.previewLinkGame(link) }
    },
    async previewLinkGame(link) {
      await delay(300)
      const manifest = manifests.get(linkedGameId(link.gameId))
      if (!manifest) throw new Error(`Nothing found at ${link.url}`)
      return { link, manifest: structuredClone(manifest), run: resolveRun(manifest, plugins, currentPlatform()), setup: false }
    },
    async addFromLink(link) {
      await delay(400)
      const id = linkedGameId(link.gameId)
      const existing = states.get(id)
      if (existing) return toGame(existing)
      const s: GameState = { id, catalogId: null, manifestUrl: link.url, link, addedAt: new Date().toISOString(), favorite: false, playtimeMinutes: 0, install: { kind: 'not-installed' } }
      states.set(id, s)
      emit({ type: 'library-changed' })
      return toGame(s)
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
        manifestUrl: catalogManifestUrl(catalogId, gameId),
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
      return fullSettings()
    },
    async updateSettings(patch) {
      const { plugins: _own, ...rest } = patch
      settings = { ...settings, ...rest }
      emit({ type: 'settings-changed', settings: fullSettings() })
      return fullSettings()
    },
    async setTheme(theme) {
      settings = { ...settings, theme }
    },

    async listPlugins() {
      return structuredClone(plugins)
    },
    async setPluginEnabled(id, enabled) {
      const p = mustPlugin(id)
      if (p.required && !enabled) throw new Error('The native plugin cannot be disabled')
      p.enabled = enabled
      return pluginsChanged(id)
    },
    async updatePluginConfig(id, patch) {
      const p = mustPlugin(id)
      const cur = settings.plugins[id] ?? { enabled: p.enabled, config: {} }
      settings = { ...settings, plugins: { ...settings.plugins, [id]: { ...cur, config: applyPatch(p.settings, cur.config, patch) } } }
      return pluginsChanged(id)
    },
    async installPlugin() {
      throw new Error('Installing plugins needs the desktop app')
    },
    async removePlugin(id) {
      if (mustPlugin(id).kind === 'builtin') throw new Error('Built-in plugins cannot be removed; disable them instead')
      plugins = plugins.filter((p) => p.id !== id)
      pluginsChanged()
    },
    async refreshPlugins() {
      return structuredClone(plugins)
    },

    async searchMetadata(q) {
      await delay(450)
      const p = mustPlugin(METADATA_PLUGIN_ID)
      if (!p.enabled) throw new Error('No game details plugin is enabled')
      return mockMetadata(q.query.trim() || q.gameName || '')
    },
    async applyMetadata(id, c, { fields, query }) {
      await delay(300)
      const s = must(id)
      manifests.set(id, applyMetadata(manifests.get(id)!, c, fields))
      s.metadata = metadataLink(c, fields, query)
      emit({ type: 'library-changed' })
      return changed(s)
    },
    async refreshMetadata(id) {
      await delay(400)
      const link = must(id).metadata
      if (!link) throw new Error('The game has no linked details source')
      return mockMetadata(link.query).results.find((r) => r.id === link.resultId) ?? null
    },
    async unlinkMetadata(id) {
      const s = must(id)
      delete s.metadata
      return changed(s)
    },

    ...createMockUpdater((update) => emit({ type: 'update-changed', update })),

    async getIdentity() {
      return mockIdentity(settings.social.displayName)
    },
    async createShare() {
      const from = mockIdentity(settings.social.displayName)
      let skipped = 0
      const games: SharedGame[] = []
      for (const s of states.values()) {
        const src = catalogs.find((c) => c.id === s.catalogId)
        const link = s.link ?? (src ? { url: src.url, gameId: s.id } : null)
        const m = manifests.get(s.id)
        if (!link || !m || s.hidden) {
          if (!s.hidden) skipped++
          continue
        }
        games.push({ link, title: m.title, poster: m.media.poster, genres: m.genres })
      }
      const share: LibraryShare = {
        schema: SHARE_SCHEMA,
        from: { peerId: from.peerId, displayName: from.displayName },
        createdAt: new Date().toISOString(),
        catalogs: catalogs.filter((c) => c.kind === 'remote').map((c) => ({ url: c.url, name: c.name })),
        games,
        signature: 'mock'
      }
      return { share, link: await encodeShareLink(share), skipped }
    },
    async saveShareFile() {
      return null
    },
    async openShare(input) {
      await delay(200)
      const share = await decodeShareText(input)
      return { share, verified: !!share.signature, friend: friends.some((f) => f.peerId === share.from.peerId) }
    },
    async listFriends() {
      return structuredClone(friends)
    },
    async listFriendRequests() {
      return structuredClone(requests)
    },
    async acceptFriendRequest(peerId) {
      const r = requests.find((x) => x.peerId === peerId)
      if (!r) throw new Error('This friend request is gone')
      requests = requests.filter((x) => x !== r)
      return api.addFriend(peerId, r.displayName)
    },
    async declineFriendRequest(peerId) {
      requests = requests.filter((x) => x.peerId !== peerId)
      emit({ type: 'friends-changed' })
    },
    async getInvite() {
      const me = mockIdentity(settings.social.displayName)
      return `launchplay://friend/${me.peerId}?name=${encodeURIComponent(me.displayName)}`
    },
    async addFriend(invite, name) {
      const m = invite.trim().match(/^(?:launchplay:\/\/friend\/)?([ybndrfg8ejkmcpqxot1uwisza345h769]{52})\/?(?:\?name=([^&]*))?/i)
      if (!m) throw new Error('Paste the invite link your friend sent, or their id')
      const peerId = m[1].toLowerCase()
      const existing = friends.find((f) => f.peerId === peerId)
      if (existing) return structuredClone(existing)
      const f = { peerId, displayName: (m[2] && decodeURIComponent(m[2])) || name || peerId.slice(0, 4), addedAt: new Date().toISOString(), online: false }
      friends.push(f)
      emit({ type: 'friends-changed' })
      return structuredClone(f)
    },
    async renameFriend(peerId, name) {
      const f = friends.find((x) => x.peerId === peerId)
      if (!f) throw new Error('Not in your friends')
      if (name?.trim()) f.displayName = name.trim()
      emit({ type: 'friends-changed' })
      return structuredClone(f)
    },
    async removeFriend(peerId) {
      friends = friends.filter((f) => f.peerId !== peerId)
      emit({ type: 'friends-changed' })
    },
    async friendLibrary(peerId) {
      const f = friends.find((x) => x.peerId === peerId)
      if (!f?.libraryAt) return null
      const games: SharedGame[] = [...manifests.values()].slice(0, f.libraryGames ?? 3).map((m) => ({ link: { url: catalogs[0]?.url ?? 'https://example.com/catalog.json', gameId: m.id }, title: m.title, poster: m.media.poster, genres: m.genres }))
      const share: LibraryShare = { schema: SHARE_SCHEMA, from: { peerId, displayName: f.displayName }, createdAt: f.libraryAt, catalogs: catalogs.filter((c) => c.kind === 'remote').slice(0, 1).map((c) => ({ url: c.url, name: c.name })), games, signature: 'mock' }
      return { share, verified: true, friend: true }
    },

    async platform() {
      return platform
    },

    async takeOpenLink() {
      // `npm run web` takes the link from the page address: ?open=launchplay%3A%2F%2Fopen%3Furl%3D…
      const search = (globalThis as { location?: { search?: string } }).location?.search
      const deep = search ? new URLSearchParams(search).get('open') : null
      if (openLinkTaken || !deep) return null
      openLinkTaken = true
      return parseDeepLink(deep)
    },

    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  return api
}

function hashStr(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

const MOCK_METADATA_SOURCE = 'https://metadata.example.com/v1/search?q={{query}}'

function metadataLink(c: MetadataCandidate, fields: NonNullable<GameState['metadata']>['fields'], query: string): NonNullable<GameState['metadata']> {
  return {
    pluginId: METADATA_PLUGIN_ID,
    template: c.source.template,
    sourceName: c.source.name,
    query,
    resultId: c.id,
    url: c.url,
    title: c.title,
    fields,
    fetchedAt: new Date().toISOString()
  }
}

/** Fake search results: the query's own game plus a remaster and a sequel, with generated art. */
function mockMetadata(query: string) {
  const title = query
    .trim()
    .split(/\s+/)
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join(' ')
  const source = { template: MOCK_METADATA_SOURCE, name: 'Open Games DB', requestUrl: MOCK_METADATA_SOURCE.replace('{{query}}', encodeURIComponent(query)) }
  const variants = [
    { title, year: 2019, score: 0.95 },
    { title: `${title}: Definitive Edition`, year: 2023, score: 0.7 },
    { title: `${title} II`, year: 2025, score: 0.6 }
  ]
  const results: MetadataCandidate[] = title
    ? variants.map((v, i) => {
        const { style, seed } = styleForTitle(v.title)
        return {
          id: `ogdb-${metadataSlug(v.title)}`,
          title: v.title,
          tagline: i === 0 ? 'A hand-crafted adventure about finding your way home.' : undefined,
          description: `${v.title} is a ${['story-driven adventure', 'remastered classic', 'sequel'][i]} released in ${v.year}. Explore, solve puzzles and uncover the secrets of a world that remembers you.`,
          developer: ['Lantern Works', 'Lantern Works', 'Northbound Studio'][i],
          publisher: 'Open Games',
          releaseDate: `${v.year}-05-14`,
          genres: [['Adventure', 'Puzzle'], ['Adventure', 'Puzzle'], ['Action', 'Adventure']][i],
          tags: ['Singleplayer', 'Atmospheric', 'Story rich'],
          ageRating: '12+',
          players: { min: 1, max: 1 },
          url: `https://metadata.example.com/games/${metadataSlug(v.title)}`,
          media: {
            poster: makeArt(style, 'poster', seed, v.title),
            hero: makeArt(style, 'hero', seed),
            screenshots: [1, 2, 3].map((n) => makeArt({ ...style, hue: style.hue + n * 14 }, 'shot', seed + n)),
            videos: [{ title: 'Trailer', url: 'https://metadata.example.com/media/trailer.mp4', thumbnail: makeArt(style, 'shot', seed + 9) }],
            accentColor: `hsl(${style.hue}, 70%, 50%)`
          },
          score: v.score,
          source
        }
      })
    : []
  return { results: rankCandidates([results], query), sources: [{ template: MOCK_METADATA_SOURCE, name: source.name, count: results.length }] }
}

/** The mock launcher's identity: a fixed, well-formed peer id. */
function mockIdentity(name: string): PeerIdentity {
  const peerId = z32encode(Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) & 255))
  return { peerId, displayName: name.trim() || 'Player', avatarColor: peerColor(peerId) }
}
