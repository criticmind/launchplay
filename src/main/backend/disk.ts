import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { ApiEvent, BackendApi } from '../../shared/api'
import { pickBuild, toPlatform } from '../../shared/builds'
import { applyMetadata as mergeMetadata, METADATA_FIELDS, type MetadataCandidate, type MetadataField, type MetadataLink, type MetadataResult } from '../../shared/metadata'
import { orderBuilds, platformName, type RunPlan } from '../../shared/plugins'
import { makeArt, styleForTitle } from '../../shared/mock/art'
import { detectKind, parseName, slugify } from '../../shared/naming'
import type { AppSettings, CatalogEntry, CatalogGamePreview, Friend, FriendRequest, GameBuild, GameLink, GameUpdateCheck, GameManifest, GameState, ImportCandidate, LibraryGame, LibraryShare, PeerIdentity, SaveBackup, SharedGame, ShareExport } from '../../shared/types'
import { decodeShareText, encodeShareLink, isShareText, parseShare, peerColor, publicLink, publicUrl, SHARE_SCHEMA } from '../../shared/share'
import { Peers, verifyShare, type SecretBox } from './peers'
import { FriendList, inviteLink, parseInvite } from './friends'
import { FriendNetwork, type NetworkOptions } from '../p2p/network'
import type { WireMessage } from '../p2p/wire'
import { Catalogs, type ResolvedManifest } from './catalogs'
import { copyInto, findExecutables, pathExists, pathSize } from './fsutil'
import { detectLink, linkEntry } from './links'
import { buildFormat, formatFor, installBuild } from './installer'
import { canStayInPlace, importRecord, migrateImportedFrom } from '../../shared/library'
import type { RunningGame } from './launcher'
import { nativePlugin } from '../plugins/native'
import { PluginRegistry } from '../plugins/registry'
import { winePlugin } from '../plugins/wine'
import { retroarchPlugin } from '../plugins/retroarch'
import { detectRom, mayBeRom, romInArchive, ROM_HEADER_BYTES } from '../../shared/roms'
import { readHead, zipEntries } from './zipinfo'
import { metadataPlugin } from '../plugins/metadata'
import { cacheImage, cacheManifestMedia, mediaUrl, urlKey } from './media'
import type { Fetcher } from './net'
import { defaultDirs, expandVars, type KnownDirs } from './paths'
import { loadSettings, saveSettings, type StoredSettings } from './settings'
import { copyIn, copyOut, newBackupId, resolveLocations, type StoredBackup } from './saves'
import { safeSegment, Storage } from './storage'
import { normalizeGenres } from '../../shared/genres'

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
  /** How often catalogs are re-fetched when they do not say (source.refresh). Default: 1 hour. */
  syncAfterMs?: number
  /** How often due catalog refreshes are checked, in ms; 0 turns background refresh off. Default: 1 minute. */
  refreshTickMs?: number
  /** Keeps this launcher's private key encrypted with the OS keychain (Electron safeStorage). */
  secretBox?: SecretBox
  /**
   * Direct connections to friends (HyperDHT + mDNS), when settings allow them. Absent: never
   * (tests); `{}`: the public HyperDHT network. Tests pass a local testnet in `dht`.
   */
  p2p?: Pick<NetworkOptions, 'dht' | 'dialIntervalMs' | 'lanIntervalMs'>
}

export type DiskBackend = BackendApi & {
  /** Loads the data folder. Must be awaited before the first API call. */
  ready: Promise<void>
  /** Stops background refreshes and closes the catalog index. */
  close(): void
}

/** A queued install; `update` when an installed game is brought to the manifest's version. */
interface InstallJobSpec {
  build: GameBuild
  pluginId: string
  previous: GameState['install']
  restoreSaves: boolean
  update?: boolean
}

/** Index of the library: insertion order and fast startup (library.json). */
type LibraryIndex = { id: string; addedAt: string }[]

/**
 * Disk-backed implementation of LaunchPlayApi. Everything lives as plain files under
 * the data folder; see docs/storage.md for the layout.
 */
export function createDiskBackend(opts: DiskBackendOptions): DiskBackend {
  const storage = new Storage(opts.dataDir)
  /** How often games added by a link are read again; how many games a catalog opened by a link shows. */
  const LINK_REFRESH_MS = opts.syncAfterMs ?? 60 * 60 * 1000
  const LINK_PREVIEW_GAMES = 60
  const catalogs = new Catalogs(storage, opts.fetch, { refreshMs: opts.syncAfterMs })
  const dirs = opts.dirs ?? defaultDirs(opts.platform)
  const platform = toPlatform(opts.platform)
  const host: Host = opts.host ?? { reveal: () => {}, openPath: async () => {} }
  const games = new Map<string, LibraryGame>()
  const pendingAdds = new Map<string, Promise<LibraryGame>>()
  const running = new Map<string, RunningGame>()
  const installQueue: string[] = []
  const queued = new Map<string, InstallJobSpec>()
  const activeInstalls = new Set<string>()
  const listeners = new Set<(e: ApiEvent) => void>()
  let settings: StoredSettings
  const peers = new Peers(storage, opts.secretBox)
  const friends = new FriendList(storage)
  /** Verified shares opened in this session, by sender: kept as the library of a friend added afterwards. */
  const openedShares = new Map<string, LibraryShare>()
  let network: FriendNetwork | null = null
  let networkChange: Promise<void> = Promise.resolve()
  /** Friends connected now. */
  const online = new Set<string>()
  /** Friends who have not added this launcher yet (they answered, but as strangers). */
  const awaiting = new Set<string>()
  /** Launchers that added this one but are not in the friend list; lost on restart, they ask again. */
  const requests = new Map<string, FriendRequest>()
  /** What connected friends play now (only those who show it). */
  const playing = new Map<string, { id: string; title: string }>()
  let pushTimer: NodeJS.Timeout | undefined
  const declined = new Set<string>()
  const MAX_REQUESTS = 20

  const plugins = new PluginRegistry({
    storage,
    builtins: [nativePlugin, winePlugin, retroarchPlugin, metadataPlugin],
    fetch: opts.fetch,
    host: { platform: opts.platform, os: platform, arch: opts.arch ?? process.arch, dirs },
    stored: () => settings.plugins,
    async save(next) {
      settings = { ...settings, plugins: next }
      await saveSettings(storage, settings)
    },
    appSettings: () => fullSettings()
  })

  /** Reacts to the backend's own events (e.g. tells connected friends); set once the friend network code is defined. */
  let onOwnEvent: (e: ApiEvent) => void = () => {}
  const emit = (e: ApiEvent) => {
    listeners.forEach((l) => l(e))
    onOwnEvent(e)
  }
  const clone = (g: LibraryGame): LibraryGame => ({ ...structuredClone(g), run: plugins.resolve(g.manifest) })
  const fullSettings = (): AppSettings => structuredClone({ ...settings, catalogs: catalogs.list(), plugins: plugins.settingsObject() })
  const must = (id: string) => {
    const g = games.get(id)
    if (!g) throw new Error(`Game ${id} is not in the library`)
    return g
  }
  const statePath = (id: string) => join(storage.gameDir(id), 'state.json')
  /** The build an installed game came from (same platform), or the one that would be installed now. */
  const buildOf = (g: LibraryGame): GameBuild | undefined => {
    const st = g.state.install
    if ((st.kind === 'installed' || st.kind === 'update-available') && st.platform)
      return orderBuilds(g.manifest.builds.filter((b) => b.platform === st.platform), platform, opts.arch)[0]
    const plan = plugins.resolve(g.manifest)
    return plan.ok ? plan.build : pickBuild(g.manifest, platform, opts.arch)
  }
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

  /** Where the install state before an update is kept while the update runs, so a quit cannot lose the game. */
  const previousInstallPath = (id: string) => join(storage.gameDir(id), 'install.previous.json')

  /** The state before an update that did not finish (the app quit), with the old folder put back. */
  async function interruptedUpdate(id: string): Promise<GameState['install'] | null> {
    const previous = await storage.readJson<GameState['install']>(previousInstallPath(id))
    if (!previous || (previous.kind !== 'installed' && previous.kind !== 'update-available')) return null
    const aside = `${join(settings.libraryPath, safeSegment(id))}.previous`
    if (await pathExists(aside)) {
      await rm(previous.path, { recursive: true, force: true })
      await rename(aside, previous.path)
    }
    await storage.remove(previousInstallPath(id))
    return (await pathExists(previous.path)) ? previous : null
  }

  async function load() {
    settings = await loadSettings(storage, dirs.home)
    await catalogs.load()
    await friends.load()
    await plugins.load()
    // Directories are the source of truth; library.json only keeps the order.
    const index = (await storage.readJson<LibraryIndex>(storage.path('library.json'))) ?? []
    const order = new Map(index.map((e, i) => [e.id, i]))
    const loaded: LibraryGame[] = []
    for (const dir of await storage.list(storage.path('games'))) {
      const manifest = await storage.readJson<GameManifest>(join(storage.path('games', dir), 'manifest.json'))
      const state = await storage.readJson<GameState>(join(storage.path('games', dir), 'state.json'))
      if (!manifest || !state) continue
      // An install interrupted by quitting the app starts over; an interrupted update goes back to the old version.
      if (state.install.kind === 'installing') state.install = await interruptedUpdate(state.id) ?? { kind: 'not-installed' }
      // Entries imported before the import mode was stored get it from where the files are.
      if (migrateImportedFrom(state, insideLibrary)) await storage.writeJson(join(storage.path('games', dir), 'state.json'), state)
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

  /** Caches a resolved manifest's media and writes manifest.source.json + manifest.json. */
  async function storeManifest(resolved: ResolvedManifest): Promise<GameManifest> {
    const dir = storage.gameDir(resolved.manifest.id)
    const manifest = await cacheManifestMedia(storage, opts.fetch, resolved.manifest)
    await storage.writeJson(join(dir, 'manifest.source.json'), sourceRecord(resolved))
    await storage.writeJson(join(dir, 'manifest.json'), manifest)
    return manifest
  }

  /** What is compared to tell whether a game's metadata changed upstream. */
  const sourceRecord = (r: ResolvedManifest) =>
    r.manifest.security || r.texts ? { document: r.raw, url: r.url, ...(r.manifest.security ? { security: r.manifest.security } : {}), ...(r.texts ? { texts: r.texts } : {}) } : r.raw

  /** Re-reads the metadata of a library game: through its link, its catalog entry, or the URL it came from. */
  async function resolveGame(g: LibraryGame): Promise<ResolvedManifest | null> {
    if (g.state.link) return catalogs.resolve(await linkEntry(opts.fetch, g.state.link))
    const entry = g.state.catalogId ? catalogs.entry(g.state.catalogId, g.state.id) : undefined
    if (entry) return catalogs.resolve(entry)
    // Gone from the catalog: a plain manifest link may still work; inline games cannot be refreshed.
    if (!/^(https?|file):/.test(g.state.manifestUrl) || g.state.manifestUrl.includes('#')) return null
    return catalogs.resolve({ id: g.state.id, ref: { kind: 'manifest', url: g.state.manifestUrl } })
  }

  /** Refreshes library games that came from a catalog whose metadata changed upstream. */
  const refreshGamesFrom = (catalogId: string) => refreshGames([...games.values()].filter((x) => x.state.catalogId === catalogId))

  /**
   * Re-reads the metadata of the given games and stores it when it changed upstream.
   * Returns the games that could not be read.
   */
  async function refreshGames(list: LibraryGame[]): Promise<GameUpdateCheck['failed']> {
    const failed: GameUpdateCheck['failed'] = []
    for (const g of list) {
      try {
        const resolved = await resolveGame(g)
        if (!resolved) continue
        const prev = await storage.readJson(join(storage.gameDir(g.state.id), 'manifest.source.json'))
        if (JSON.stringify(prev) === JSON.stringify(sourceRecord(resolved))) continue
        // The game may have been removed while its metadata was read.
        if (games.get(g.state.id) !== g) continue
        g.manifest = await storeManifest(resolved)
        g.state.manifestUrl = resolved.url
        await reapplyMetadata(g)
        reconcileUpdate(g)
        await saveState(g)
        autoUpdate(g)
      } catch (e) {
        console.warn(`[library] refresh ${g.state.id}: ${(e as Error).message}`)
        failed.push({ id: g.state.id, error: (e as Error).message })
      }
    }
    return failed
  }

  /** Whether a game has a link, catalog or manifest URL its metadata can be read again from. */
  const hasSource = (g: LibraryGame) => g.state.manifestUrl !== 'local:' || Boolean(g.state.link)
  const isInstalled = (g: LibraryGame) => g.state.install.kind === 'installed' || g.state.install.kind === 'update-available'

  /** Looks for new versions now: re-reads the catalogs of the games, then each game's manifest. */
  async function checkGameUpdates(id?: string): Promise<GameUpdateCheck> {
    const list = id ? [must(id)] : [...games.values()].filter((g) => isInstalled(g) && hasSource(g))
    const connected = new Set(catalogs.list().map((c) => c.id))
    const catalogIds = new Set(list.map((g) => g.state.catalogId).filter((c): c is string => !!c && connected.has(c)))
    for (const c of catalogIds) {
      // A catalog that cannot be read keeps its last entries: the manifests are still read below.
      await catalogs.sync(c, () => emit({ type: 'catalogs-changed' }), { force: true }).catch((e) => console.warn(`[catalogs] ${c}: ${(e as Error).message}`))
    }
    if (catalogIds.size) emit({ type: 'catalogs-changed' })
    const failed = await refreshGames(list.filter(hasSource))
    return {
      checkedAt: new Date().toISOString(),
      checked: list.length,
      updates: list.filter((g) => games.get(g.state.id)?.state.install.kind === 'update-available').map((g) => g.state.id),
      failed
    }
  }

  /** Starts the update of a game that has one, when the settings say so and the game is not running. */
  function autoUpdate(g: LibraryGame) {
    if (!settings.gameUpdates.autoInstall || g.state.install.kind !== 'update-available' || running.has(g.state.id)) return
    updateGame(g.state.id).catch((e) => console.warn(`[library] auto-update ${g.state.id}: ${(e as Error).message}`))
  }

  async function sync(id: string, force = true) {
    const src = await catalogs.sync(id, () => emit({ type: 'catalogs-changed' }), { force })
    emit({ type: 'catalogs-changed' })
    if (src.status === 'ok') void refreshGamesFrom(id)
    return src
  }

  /** Background refresh: catalogs whose time has come, and local catalog files that changed. */
  let refreshing = false
  let linksCheckedAt = Date.now()
  async function refreshDue() {
    if (refreshing) return
    refreshing = true
    try {
      for (const id of await catalogs.due()) await sync(id, false)
      // Games added by a link have no catalog that tells when they changed: they are read again every hour.
      if (Date.now() - linksCheckedAt >= LINK_REFRESH_MS) {
        linksCheckedAt = Date.now()
        // So are games whose catalog is gone but whose manifest link still works.
        const connected = new Set(catalogs.list().map((c) => c.id))
        await refreshGames([...games.values()].filter((g) => g.state.link || (hasSource(g) && !(g.state.catalogId && connected.has(g.state.catalogId)))))
      }
    } catch (e) {
      console.warn(`[catalogs] background refresh: ${(e as Error).message}`)
    } finally {
      refreshing = false
    }
  }

  async function addFromCatalog(catalogId: string, gameId: string): Promise<LibraryGame> {
    const existing = games.get(gameId)
    if (existing) return clone(existing)
    const pending = pendingAdds.get(gameId)
    if (pending) return pending
    const entry = catalogs.entry(catalogId, gameId)
    if (!entry) throw new Error(`Game ${gameId} is not in catalog ${catalogId}`)
    return addEntry(entry, { catalogId })
  }

  /** Adds a game by its link (a manifest, folder, repository, or a game of a catalog that is not connected). */
  async function addFromLink(link: GameLink): Promise<LibraryGame> {
    const entry = await linkEntry(opts.fetch, link)
    const existing = games.get(entry.id)
    if (existing) return clone(existing)
    return pendingAdds.get(entry.id) ?? addEntry(entry, { catalogId: null, link })
  }

  /** Reads an entry's metadata, stores it with its media, and puts the game into the library. */
  function addEntry(entry: CatalogEntry, from: { catalogId: string | null; link?: GameLink }): Promise<LibraryGame> {
    const gameId = entry.id
    const p = (async () => {
      try {
        const resolved = await catalogs.resolve(entry)
        const manifest = await storeManifest(resolved)
        const state: GameState = {
          id: gameId,
          catalogId: from.catalogId,
          manifestUrl: resolved.url,
          ...(from.link ? { link: from.link } : {}),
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

  /** A game's metadata for a look before adding it. Pictures go to a scratch folder: nothing is added to the library. */
  async function previewEntry(entry: CatalogEntry, from: { catalogId?: string; link?: GameLink }): Promise<CatalogGamePreview> {
    const { manifest: parsed } = await catalogs.resolve(entry)
    const dir = storage.path('cache', 'previews', 'games', safeSegment(entry.id))
    await storage.remove(dir)
    const manifest = await cacheManifestMedia(storage, opts.fetch, parsed, dir)
    const run = plugins.resolve(manifest)
    return { ...from, manifest, run, setup: run.ok && !!plugins.resolveSetup(run.build) }
  }

  /* ───────────── Friends: library shares (docs/friends.md) ───────────── */

  async function identity(): Promise<PeerIdentity> {
    const { peerId } = await peers.identity()
    return { peerId, displayName: myName(), avatarColor: peerColor(peerId) }
  }

  /** Web link of a game's cover as its metadata gives it (the library keeps only a local copy). */
  async function remotePoster(g: LibraryGame): Promise<string | undefined> {
    const rec = await storage.readJson<Record<string, unknown>>(join(storage.gameDir(g.state.id), 'manifest.source.json')).catch(() => null)
    if (!rec) return undefined
    const doc = (rec.document && typeof rec.url === 'string' ? rec.document : rec) as { media?: { poster?: unknown }; poster?: unknown }
    const base = typeof rec.url === 'string' && rec.document ? rec.url : g.state.manifestUrl
    const poster = doc?.media?.poster ?? doc?.poster
    if (typeof poster !== 'string') return undefined
    try {
      return publicUrl(new URL(poster, base).toString()) ?? undefined
    } catch {
      return undefined
    }
  }

  /** Where a friend can add the game from: its link, or its catalog and id. Null for games from disk or a local file. */
  function shareLink(g: LibraryGame): GameLink | null {
    if (g.state.link) return publicLink(g.state.link)
    const src = g.state.catalogId ? catalogs.list().find((c) => c.id === g.state.catalogId) : undefined
    return src?.kind === 'remote' ? publicLink({ url: src.url, gameId: g.state.id }) : null
  }

  async function createShare(): Promise<ShareExport> {
    const from = await identity()
    let skipped = 0
    const shared: SharedGame[] = []
    for (const g of games.values()) {
      if (g.state.hidden) continue
      const link = shareLink(g)
      if (!link) {
        skipped++
        continue
      }
      const entry = g.state.catalogId ? catalogs.entry(g.state.catalogId, g.state.id) : undefined
      const poster = await remotePoster(g)
      const titles = Object.fromEntries(Object.entries(g.manifest.locales ?? {}).flatMap(([l, x]) => (x.title ? [[l, x.title]] : [])))
      shared.push({
        link,
        title: g.manifest.title,
        ...(Object.keys(titles).length ? { titles } : entry?.titles ? { titles: entry.titles } : {}),
        ...(poster ? { poster } : {}),
        ...(g.manifest.genres.length ? { genres: g.manifest.genres } : {})
      })
    }
    const sources = catalogs.list().filter((c) => c.enabled && c.kind === 'remote')
    const share: LibraryShare = {
      schema: SHARE_SCHEMA,
      from: { peerId: from.peerId, displayName: from.displayName },
      createdAt: new Date().toISOString(),
      catalogs: sources.flatMap((c) => {
        const url = publicUrl(c.url)
        return url ? [{ url, name: c.name }] : []
      }),
      games: shared
    }
    const signed = await peers.sign(share)
    return { share: signed, link: await encodeShareLink(signed), skipped }
  }

  /** A share from its link, its JSON, or a .lpshare file. */
  async function openShare(input: string) {
    let text = input.trim()
    if (!isShareText(text)) {
      const path = text.startsWith('file:') ? fileURLToPath(text) : text
      const info = await stat(path).catch(() => null)
      if (!info?.isFile()) throw new Error('Paste a share link, or pick a .lpshare file')
      if (info.size > 4 * 1024 * 1024) throw new Error('This file is too big to be a library share')
      text = await readFile(path, 'utf8')
    }
    const share = await decodeShareText(text)
    const verified = verifyShare(share)
    if (verified) {
      openedShares.set(share.from.peerId, share)
      if (await friends.saveLibrary(share)) emit({ type: 'friends-changed' })
    }
    return { share, verified, friend: friends.has(share.from.peerId) }
  }

  async function addFriend(invite: string, name?: string) {
    const { peerId, name: invited } = parseInvite(invite)
    const me = await peers.identity()
    const share = openedShares.get(peerId)
    await friends.add(peerId, invited ?? name ?? share?.from.displayName ?? '', me.peerId)
    if (share) await friends.saveLibrary(share)
    requests.delete(peerId)
    declined.delete(peerId)
    network?.dial(peerId, true)
    friendsChanged()
    return withLive((await friends.get(peerId))!)
  }

  /* ───────────── Friends: direct connections (docs/friends.md, "Connections") ───────────── */

  const withLive = (f: Friend): Friend => ({
    ...f,
    online: online.has(f.peerId),
    ...(awaiting.has(f.peerId) ? { awaiting: true } : {}),
    ...(playing.has(f.peerId) && online.has(f.peerId) ? { nowPlaying: playing.get(f.peerId) } : {})
  })
  const friendsChanged = () => emit({ type: 'friends-changed' })

  /** Starts, restarts or stops the network to match the settings. Calls run one after another. */
  function syncNetwork(): Promise<void> {
    networkChange = networkChange.then(async () => {
      const want = !!opts.p2p && settings.social.directConnections
      if (network && (!want || network.lan !== settings.social.localNetwork)) {
        const old = network
        network = null
        await old.stop()
        online.clear()
        friendsChanged()
      }
      if (!want || network) return
      const { seed } = await peers.identity()
      const net = new FriendNetwork({
        seed,
        lan: settings.social.localNetwork,
        ...opts.p2p,
        hooks: {
          name: () => myName(),
          isFriend: (id) => friends.has(id),
          friends: () => friends.ids(),
          onOnline(id, name) {
            online.add(id)
            awaiting.delete(id)
            void friends.seen(id, name).then(friendsChanged)
            // Each side asks for the other's library and tells what it plays.
            net.send(id, { t: 'library-request' })
            net.send(id, { t: 'presence', playing: nowPlaying() })
          },
          onOffline(id) {
            online.delete(id)
            playing.delete(id)
            void friends.seen(id).then(friendsChanged)
          },
          onRequest(id, name) {
            if (declined.has(id) || (requests.size >= MAX_REQUESTS && !requests.has(id))) return
            const isNew = !requests.has(id)
            requests.set(id, { peerId: id, displayName: name || id.slice(0, 4), avatarColor: peerColor(id), at: new Date().toISOString() })
            if (isNew) friendsChanged()
          },
          onAwaiting(id, waiting) {
            if (waiting === awaiting.has(id)) return
            if (waiting) awaiting.add(id)
            else awaiting.delete(id)
            friendsChanged()
          },
          onMessage: (id, msg) => void onFriendMessage(id, msg).catch(() => {})
        }
      })
      // Starting waits for the DHT, which takes long without internet: it goes on in the background.
      network = net
      net.start().catch((e: Error) => {
        console.warn(`[friends] could not start direct connections: ${e.message}`)
        if (network === net) network = null
        void net.stop().catch(() => {})
      })
    })
    return networkChange
  }

  /** Messages from connected friends (docs/friends.md, "Protocol"). */
  async function onFriendMessage(id: string, msg: WireMessage) {
    switch (msg.t) {
      case 'library-request':
        network?.send(id, { t: 'library', share: settings.social.showLibrary ? (await createShare()).share : null })
        break
      case 'library': {
        if (msg.share === null) {
          // They stopped sharing: their kept library goes too.
          if (await friends.forgetLibrary(id)) friendsChanged()
          break
        }
        let share: LibraryShare
        try {
          share = parseShare(msg.share)
        } catch {
          break
        }
        if (share.from.peerId !== id || !verifyShare(share)) break
        if (await friends.saveLibrary(share)) friendsChanged()
        break
      }
      case 'presence': {
        const p = msg.playing
        if (p && typeof p.id === 'string') playing.set(id, { id: p.id.slice(0, 200), title: String(p.title ?? p.id).slice(0, 200) })
        else playing.delete(id)
        friendsChanged()
        break
      }
      case 'name':
        if (typeof msg.name === 'string') await friends.seen(id, msg.name.slice(0, 64))
        friendsChanged()
        break
    }
  }

  /** The game running now, when the user lets friends see it. */
  function nowPlaying(): { id: string; title: string } | null {
    if (!settings.social.showNowPlaying) return null
    const id = [...running.keys()][0]
    const g = id ? games.get(id) : undefined
    return g ? { id: g.state.id, title: g.manifest.title } : null
  }

  /** Sends the library to connected friends a few seconds after it changed (or stopped being shared). */
  function pushLibrary(delayMs = 3000) {
    clearTimeout(pushTimer)
    pushTimer = setTimeout(async () => {
      const net = network
      if (!net || !net.online().length) return
      const share = settings.social.showLibrary ? (await createShare()).share : null
      net.broadcast({ t: 'library', share })
    }, delayMs)
    pushTimer.unref?.()
  }

  onOwnEvent = (e) => {
    if (e.type === 'library-changed' || e.type === 'catalogs-changed') pushLibrary()
    else if (e.type === 'running-changed') network?.broadcast({ t: 'presence', playing: nowPlaying() })
  }

  let lastSocial = ''
  /** After a settings change: tell friends the new name, library or game, as the settings now allow. */
  function socialChanged() {
    const s = settings.social
    const key = JSON.stringify([s.displayName, s.showLibrary, s.showNowPlaying])
    if (key === lastSocial) return
    const [name, lib, play] = lastSocial ? (JSON.parse(lastSocial) as [string, boolean, boolean]) : [s.displayName, s.showLibrary, s.showNowPlaying]
    lastSocial = key
    if (name !== s.displayName) network?.broadcast({ t: 'name', name: myName() })
    if (lib !== s.showLibrary) pushLibrary(0)
    if (play !== s.showNowPlaying) network?.broadcast({ t: 'presence', playing: nowPlaying() })
  }

  function myName() {
    const name = settings.social.displayName.trim()
    if (name) return name.slice(0, 64)
    try {
      return userInfo().username.slice(0, 64)
    } catch {
      return 'LaunchPlay'
    }
  }

  /* ───────────── Install queue ───────────── */

  function queueInstall(id: string, build: GameBuild, pluginId: string, restoreSaves: boolean, update = false) {
    const g = must(id)
    if (g.state.install.kind === 'installing') return
    const previous = g.state.install
    const from = update && (previous.kind === 'installed' || previous.kind === 'update-available') ? previous.version : undefined
    g.state.install = { kind: 'installing', progress: 0, ...(from ? { from } : {}) }
    void saveState(g)
    queued.set(id, { build, pluginId, previous, restoreSaves, update: Boolean(from) })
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
      void (job.update ? runUpdate(id, job) : runInstall(id, job.build, job.pluginId, job.previous, job.restoreSaves)).finally(() => {
        activeInstalls.delete(id)
        pumpInstalls()
      })
    }
  }

  /** Downloads the build into the game's folder in the library through its plugin, then runs its setup. */
  async function downloadBuild(g: LibraryGame, build: GameBuild, pluginId: string, installDir: string, from?: string) {
    let lastEmit = 0
    const plugin = plugins.get(pluginId)
    if (!plugin?.install) throw new Error(`Plugin ${pluginId} is not installed`)
    await mkdir(settings.libraryPath, { recursive: true })
    await plugin.install({
      game: g.manifest,
      fetcher: opts.fetch,
      build,
      downloadsDir: storage.path('downloads'),
      installDir,
      limitBps: settings.downloads.limitKbps ? settings.downloads.limitKbps * 1024 : null,
      onProgress({ progress, bytesPerSec }) {
        g.state.install = { kind: 'installing', progress, bytesPerSec, ...(from ? { from } : {}) }
        const now = Date.now()
        if (now - lastEmit > 250) {
          lastEmit = now
          emit({ type: 'game-updated', game: clone(g) })
        }
      }
    }, plugins.context(pluginId))
    await runSetup(g, build, installDir)
  }

  async function installedState(build: GameBuild, pluginId: string, path: string): Promise<GameState['install']> {
    return {
      kind: 'installed',
      version: build.version,
      path,
      sizeBytes: await pathSize(path),
      installedAt: new Date().toISOString(),
      runner: pluginId,
      platform: build.platform
    }
  }

  async function runInstall(id: string, build: GameBuild, pluginId: string, previous: GameState['install'], restoreSaves: boolean) {
    const g = must(id)
    const installDir = join(settings.libraryPath, safeSegment(id))
    try {
      await downloadBuild(g, build, pluginId, installDir)
      g.state.install = await installedState(build, pluginId, installDir)
      // Installed into the library folder now: the folder it was registered from is no longer used.
      if (g.state.importedFrom?.mode === 'in-place') g.state.importedFrom.mode = 'copy'
      await saveState(g)
      if (restoreSaves) await restoreLatest(id)
      emit({ type: 'install-finished', id })
    } catch (e) {
      g.state.install = previous
      await saveState(g)
      emit({ type: 'install-finished', id, error: (e as Error).message })
    }
  }

  /**
   * Brings an installed game to the manifest's version. With an `update` command for this host,
   * the command runs in the current install folder. Otherwise the build is downloaded again: the
   * old folder is moved aside, the new files go in its place, saves kept under {installDir} are
   * copied over, and the old folder is put back if anything fails.
   */
  async function runUpdate(id: string, job: InstallJobSpec) {
    const g = must(id)
    const { build, pluginId, previous } = job
    if (previous.kind !== 'installed' && previous.kind !== 'update-available') return runInstall(id, build, pluginId, previous, job.restoreSaves)
    const from = previous.version
    const installDir = join(settings.libraryPath, safeSegment(id))
    await storage.writeJson(previousInstallPath(id), previous)
    try {
      // A safety copy of the saves, wherever they are, in case the new version breaks them.
      if (g.manifest.saves?.length) await makeBackup(id, 'before-update', undefined, previous).catch((e) => console.warn(`[saves] ${id}: ${(e as Error).message}`))
      // The same version again is a repair: the files are downloaded again, the command is not run.
      const command = build.version !== from ? plugins.resolveSetup(build, 'update') : null
      if (command) {
        if (!command.ok) throw new Error(`Update: ${noPlanMessage(g.manifest.title, command)}`)
        g.state.install = { kind: 'installing', progress: 1, step: 'update', from }
        emit({ type: 'game-updated', game: clone(g) })
        if (opts.platform !== 'win32') await chmod(join(previous.path, command.launch.executable), 0o755).catch(() => {})
        const proc = await startPlan(g, command, previous.path, {
          vars: { version: build.version, previousVersion: from },
          env: { LP_UPDATE_FROM: from, LP_UPDATE_TO: build.version, LP_BUILD_URL: build.url, ...(build.sha256 ? { LP_BUILD_SHA256: build.sha256 } : {}) }
        })
        const { code } = await proc.exited
        if (code !== 0) throw new Error(`Update ${command.launch.executable} exited with code ${code ?? 'unknown'}`)
        g.state.install = await installedState(build, pluginId, previous.path)
      } else {
        const sameFolder = resolve(previous.path) === resolve(installDir)
        const aside = `${installDir}.previous`
        if (sameFolder) {
          await rm(aside, { recursive: true, force: true })
          await rename(installDir, aside)
        }
        try {
          await downloadBuild(g, build, pluginId, installDir, from)
          await carryInstallDirSaves(g, sameFolder ? aside : previous.path, installDir)
        } catch (e) {
          if (sameFolder) {
            await rm(installDir, { recursive: true, force: true })
            await rename(aside, installDir)
          }
          throw e
        }
        if (sameFolder) await rm(aside, { recursive: true, force: true })
        g.state.install = await installedState(build, pluginId, installDir)
        if (g.state.importedFrom?.mode === 'in-place') g.state.importedFrom.mode = 'copy'
      }
      await saveState(g)
      emit({ type: 'install-finished', id, update: { from, to: build.version } })
    } catch (e) {
      g.state.install = previous
      reconcileUpdate(g)
      await saveState(g)
      emit({ type: 'install-finished', id, error: (e as Error).message, update: { from, to: build.version } })
    } finally {
      await storage.remove(previousInstallPath(id))
    }
  }

  /** Copies save files that live inside the old install folder ({installDir} locations) into the new one. */
  async function carryInstallDirSaves(g: LibraryGame, fromDir: string, toDir: string) {
    const inside = (g.manifest.saves ?? []).filter((s) => s.path.includes('{installDir}'))
    const locs = resolveLocations(inside, platform, dirs, fromDir)
    if (!locs.length || !(await pathExists(fromDir))) return
    const tmp = join(storage.path('downloads'), `saves-${safeSegment(g.state.id)}-${Date.now()}`)
    try {
      if (await copyOut(locs, tmp)) await copyIn(tmp, { roots: locs.map(({ template, pattern }) => ({ template, pattern })) } as StoredBackup, dirs, toDir)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  }

  /** Queues the update of an installed game; see runUpdate. */
  async function updateGame(id: string): Promise<LibraryGame> {
    const g = must(id)
    const st = g.state.install
    if (st.kind === 'installing') return clone(g)
    if (st.kind !== 'installed' && st.kind !== 'update-available') throw new Error(`${g.manifest.title} is not installed`)
    if (running.has(id)) throw new Error(`Close ${g.manifest.title} before updating it`)
    await plugins.refresh()
    const pluginId = st.runner ?? 'launchplay.native'
    const info = plugins.list().find((p) => p.id === pluginId)
    if (!info?.enabled) throw new Error(`${g.manifest.title} was installed with ${info?.name ?? pluginId}, which is ${info ? 'disabled' : 'not installed'}`)
    const build = buildOf(g)
    if (!build) throw new Error(`No build of ${g.manifest.title} for this system`)
    // The update command needs no download; a replacement does.
    if (build.version === st.version || !plugins.resolveSetup(build, 'update')) formatFor(build, new URL(build.url).pathname)
    queueInstall(id, build, pluginId, false, true)
    return clone(g)
  }

  /* ───────────── Launch ───────────── */

  function runningChanged() {
    const ids = [...running.keys()]
    emit({ type: 'running-changed', running: ids })
    host.onRunningChanged?.(ids, fullSettings())
  }

  /** Starts a resolved launch (or setup) plan from the install folder, with the required plugins' environment. */
  async function startPlan(g: LibraryGame, plan: Extract<RunPlan, { ok: true }>, installDir: string, extra: { vars?: Record<string, string>; env?: Record<string, string> } = {}) {
    const plugin = plugins.get(plan.pluginId)
    if (!plugin?.launch) throw new Error(`${plan.pluginName} cannot start games`)
    const L = plan.launch
    const vars = { ...dirs, installDir }
    // Required plugins first (LP_WINE, WINEPREFIX…), then the scenario's own variables.
    const env: Record<string, string> = { ...extra.env }
    for (const rid of L.requires) {
      const rp = plugins.get(rid)
      if (rp?.environment) Object.assign(env, await rp.environment({ game: g.manifest, installDir }, plugins.context(rid, L.overrides[rid])))
    }
    for (const [k, v] of Object.entries(L.env)) env[k] = expandVars(v, vars, extra.vars)
    return plugin.launch(
      {
        game: g.manifest,
        build: plan.build,
        installDir,
        executable: L.executable,
        args: L.args.map((a) => expandVars(a, vars, extra.vars)),
        env,
        ...(L.cwd ? { cwd: join(installDir, L.cwd) } : {})
      },
      plugins.context(plan.pluginId, L.overrides[plan.pluginId])
    )
  }

  /** Runs the build's setup for this host (installer, script) once the files are in place. */
  async function runSetup(g: LibraryGame, build: GameBuild, installDir: string) {
    const plan = plugins.resolveSetup(build)
    if (!plan) return
    if (!plan.ok) throw new Error(`Setup: ${noPlanMessage(g.manifest.title, plan)}`)
    g.state.install = { kind: 'installing', progress: 1, step: 'setup' }
    emit({ type: 'game-updated', game: clone(g) })
    // A setup script inside an archive may have lost its executable bit.
    if (opts.platform !== 'win32') await chmod(join(installDir, plan.launch.executable), 0o755).catch(() => {})
    const proc = await startPlan(g, plan, installDir)
    const { code } = await proc.exited
    if (code !== 0) throw new Error(`Setup ${plan.launch.executable} exited with code ${code ?? 'unknown'}`)
  }

  async function launch(id: string): Promise<LibraryGame> {
    const g = must(id)
    const st = g.state.install
    if (st.kind !== 'installed' && st.kind !== 'update-available') throw new Error(`${g.manifest.title} is not installed`)
    if (running.has(id)) throw new Error(`${g.manifest.title} is already running`)
    // The launch scenario is resolved again: the manifest may have changed since the install,
    // or a required plugin may have been installed or removed. The installed platform stays.
    await plugins.refresh()
    const installedBuilds = st.platform ? g.manifest.builds.filter((b) => b.platform === st.platform) : g.manifest.builds
    const plan = plugins.resolve({ builds: installedBuilds })
    if (!plan.ok) throw new Error(noPlanMessage(g.manifest.title, plan))
    const proc = await startPlan(g, plan, st.path)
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
      if (settings.saves.autoBackupAfterSession) await makeBackup(id, 'auto').catch((e) => console.warn(`[saves] ${id}: ${(e as Error).message}`))
      // An update found while the game was running waits until it is closed.
      autoUpdate(cur)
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
    let kind = detectKind(name, isDir)
    const rom = await inspectRom(path, name, kind, st.size)
    if (rom?.kind) kind = rom.kind
    const parsed = parseName(name, kind === 'folder')
    // ROM sets name files "Title (USA, Europe) (Rev 1) [!]": the tags are not part of the title.
    const title = rom ? parsed.title.replace(/\s*[([][^)\]]*[)\]]/g, '').trim() || parsed.title : parsed.title
    const version = parsed.version
    const slug = slugify(title)
    let catalogMatch: ImportCandidate['catalogMatch']
    for (const m of catalogs.allEntries()) {
      if ((m.entry.title && slugify(m.entry.title) === slug) || m.entry.id.split('.').pop() === slug) {
        catalogMatch = m
        break
      }
    }
    const id = catalogMatch?.entry.id ?? `local.${slug}`
    const executables = rom ? [rom.executable] : kind === 'folder' ? await findExecutables(path, opts.platform) : kind === 'archive' ? [] : [name]
    return {
      path,
      name,
      kind,
      ...(rom ? { platform: rom.platform } : {}),
      sizeBytes: await pathSize(path),
      executables,
      suggested: { id, title: catalogMatch?.entry.title ?? title, version },
      catalogMatch,
      existingBackups: (await storage.list(storage.path('saves', safeSegment(id)))).length
    }
  }

  /**
   * A console ROM, by its extension and cartridge header, or a .zip holding exactly one ROM.
   * Its platform makes the import run through an emulator plugin instead of the host OS.
   */
  async function inspectRom(path: string, name: string, kind: ImportCandidate['kind'], size: number): Promise<{ kind?: 'rom'; platform: string; executable: string } | null> {
    try {
      if (kind === 'archive' && /\.zip$/i.test(name)) {
        const inner = romInArchive(await zipEntries(path))
        return inner && { platform: inner.platform, executable: inner.entry }
      }
      if (kind === 'folder' || kind === 'archive' || !mayBeRom(name)) return null
      const found = detectRom(name, await readHead(path, ROM_HEADER_BYTES), size)
      return found && { kind: 'rom', platform: found.platform, executable: name }
    } catch (e) {
      console.warn(`[import] ${path}: ${(e as Error).message}`)
      return null
    }
  }

  /** A game added from disk earlier and kept in the library without its files. */
  function keptLocalGame(title: string): LibraryGame | undefined {
    const g = games.get(`local.${slugify(title)}`)
    return g?.state.manifestUrl === 'local:' && g.state.install.kind === 'not-installed' ? g : undefined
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
  async function installFromDisk(g: LibraryGame, req: { path: string; kind: ImportCandidate['kind']; mode: 'copy' | 'in-place'; executable: string; version: string; platform?: string }) {
    const id = g.state.id
    const now = new Date().toISOString()
    if (req.kind === 'installer') {
      await host.openPath(req.path)
      throw new Error('Installers run outside LaunchPlay: finish the installer, then add the installed game folder')
    }
    if (req.mode === 'in-place' && canStayInPlace(req.kind)) {
      // A bundle or a ROM is one item of its folder: the folder is the install path.
      const single = req.kind === 'app-bundle' || req.kind === 'rom'
      const path = single ? dirname(req.path) : req.path
      const executable = single ? basename(req.path) : req.executable
      setLocalBuild(g, req, executable)
      g.state.install = { kind: 'installed', version: req.version || '1.0', path, sizeBytes: await pathSize(req.path), installedAt: now }
      return
    }
    const installDir = join(settings.libraryPath, safeSegment(id))
    g.state.install = { kind: 'installing', progress: 0.1 }
    emit({ type: 'game-updated', game: clone(g) })
    if (req.kind === 'archive') {
      buildFormat(req.path) // rejects 7z/rar early
      const build: GameBuild = { platform: req.platform || platform, version: req.version || '1.0', url: pathToFileURL(req.path).href, sizeBytes: 0, executable: req.executable || '.' }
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
  function setLocalBuild(g: LibraryGame, req: { path: string; version: string; platform?: string }, executable: string) {
    if (g.state.manifestUrl !== 'local:') return
    g.manifest.builds = [{ platform: req.platform || platform, version: req.version || '1.0', url: pathToFileURL(req.path).href, sizeBytes: 0, executable }]
  }

  /* ───────────── Save backups ───────────── */

  const backupsDir = (id: string) => storage.path('saves', safeSegment(id))
  const installPath = (g: LibraryGame) => (g.state.install.kind === 'installed' || g.state.install.kind === 'update-available' ? g.state.install.path : undefined)
  const publicBackup = ({ roots: _roots, ...b }: StoredBackup): SaveBackup => b

  async function readBackups(id: string): Promise<StoredBackup[]> {
    const out: StoredBackup[] = []
    for (const dir of await storage.list(backupsDir(id))) {
      if (dir.endsWith('.tmp')) continue
      const b = await storage.readJson<StoredBackup>(join(backupsDir(id), dir, 'backup.json'))
      if (b) out.push(b)
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  /** Copies the current save files. Returns null when the game has no save files yet. */
  async function makeBackup(id: string, reason: SaveBackup['reason'], note?: string, installed?: { path: string; version: string }): Promise<SaveBackup | null> {
    const g = must(id)
    const locs = resolveLocations(g.manifest.saves, platform, dirs, installed?.path ?? installPath(g))
    if (!locs.length) throw new Error(`The manifest of ${g.manifest.title} does not say where its saves are`)
    const now = new Date()
    const bid = newBackupId(now)
    const tmp = join(backupsDir(id), `${bid}.tmp`)
    await storage.remove(tmp)
    const copied = await copyOut(locs, tmp)
    if (!copied) {
      await storage.remove(tmp)
      return null
    }
    const st = g.state.install
    const backup: StoredBackup = {
      id: bid,
      gameId: id,
      createdAt: now.toISOString(),
      reason,
      gameVersion: installed?.version ?? (st.kind === 'installed' || st.kind === 'update-available' ? st.version : undefined),
      ...copied,
      note,
      roots: locs.map(({ template, pattern }) => ({ template, pattern }))
    }
    await storage.writeJson(join(tmp, 'backup.json'), backup)
    await rename(tmp, join(backupsDir(id), bid))
    await prune(id)
    emit({ type: 'saves-changed', id })
    return publicBackup(backup)
  }

  /** Keeps at most settings.saves.keepBackups automatic backups; manual ones are never pruned. */
  async function prune(id: string) {
    const auto = (await readBackups(id)).filter((b) => b.reason !== 'manual')
    for (const b of auto.slice(Math.max(1, settings.saves.keepBackups))) await storage.remove(join(backupsDir(id), b.id))
  }

  async function restore(id: string, backupId: string) {
    const g = must(id)
    const backup = (await readBackups(id)).find((b) => b.id === backupId)
    if (!backup) throw new Error('Backup not found')
    if (running.has(id)) throw new Error(`Close ${g.manifest.title} before restoring saves`)
    // The current saves are kept, so a restore can be undone.
    await makeBackup(id, 'before-restore').catch(() => null)
    await copyIn(join(backupsDir(id), backup.id), backup, dirs, installPath(g))
    emit({ type: 'saves-changed', id })
  }

  async function restoreLatest(id: string) {
    const latest = (await readBackups(id)).find((b) => b.reason !== 'before-restore') ?? (await readBackups(id))[0]
    if (latest) await restore(id, latest.id).catch((e) => console.warn(`[saves] restore ${id}: ${(e as Error).message}`))
  }

  /* ───────────── Game details (metadata plugins) ───────────── */

  const metadataFile = (id: string) => join(storage.gameDir(id), 'metadata.json')

  /** Downloads a result's images into games/<id>/media/ and points the result at the local copies. */
  async function cacheResultMedia(gameId: string, r: MetadataResult, fields: MetadataField[]): Promise<MetadataResult> {
    const m = r.media
    if (!m) return r
    const dir = join(storage.gameDir(gameId), 'media')
    const img = (url: string | undefined, prefix: string) => (url ? cacheImage(storage, opts.fetch, url, dir, `${prefix}-${urlKey(url)}`) : undefined)
    const media = { ...m }
    if (fields.includes('images')) {
      const [poster, hero, logo, screenshots] = await Promise.all([
        img(m.poster, 'poster'),
        img(m.hero, 'hero'),
        img(m.logo, 'logo'),
        m.screenshots ? Promise.all(m.screenshots.map((s) => img(s, 'shot') as Promise<string>)) : undefined
      ])
      Object.assign(media, { poster, hero, logo, screenshots })
    }
    if (fields.includes('videos') && m.videos)
      media.videos = await Promise.all(m.videos.map(async (v) => (v.thumbnail ? { ...v, thumbnail: (await img(v.thumbnail, 'video'))! } : v)))
    for (const k of Object.keys(media) as (keyof typeof media)[]) if (media[k] === undefined) delete media[k]
    return { ...r, media }
  }

  /**
   * Puts a result into the game's manifest and remembers it: games/<id>/metadata.json keeps the
   * result (with cached media), so it is applied again after a catalog refreshes the manifest.
   */
  async function attachMetadata(g: LibraryGame, c: MetadataCandidate, fields: MetadataField[], query: string, pluginId: string) {
    const chosen = METADATA_FIELDS.filter((f) => fields.includes(f))
    const { source, ...result } = c
    const cached = await cacheResultMedia(g.state.id, result, chosen)
    g.manifest = mergeMetadata(g.manifest, cached, chosen)
    const link: MetadataLink = {
      pluginId,
      template: source.template,
      sourceName: source.name,
      query,
      ...(c.id ? { resultId: c.id } : {}),
      ...(c.ref ? { ref: c.ref } : {}),
      ...(c.url ? { url: c.url } : {}),
      title: c.title,
      fields: chosen,
      fetchedAt: new Date().toISOString()
    }
    g.state.metadata = link
    await storage.writeJson(metadataFile(g.state.id), { link, result: cached })
  }

  /** After a catalog replaced the manifest, the details the user picked are put back. */
  async function reapplyMetadata(g: LibraryGame) {
    if (!g.state.metadata) return
    const saved = await storage.readJson<{ result: MetadataResult }>(metadataFile(g.state.id))
    if (!saved) return
    g.manifest = mergeMetadata(g.manifest, saved.result, g.state.metadata.fields)
    await storage.writeJson(join(storage.gameDir(g.state.id), 'manifest.json'), g.manifest)
  }

  function metadataPluginFor(id?: string) {
    const list = plugins.metadataPlugins()
    const found = id ? list.find((p) => p.id === id) : list[0]
    if (found) return found
    if (id && plugins.get(id)) throw new Error('The game details plugin is disabled')
    throw new Error(id ? `The plugin ${id} is not installed` : 'No game details plugin is enabled')
  }

  /* ───────────── Plugins ───────────── */

  /** Tells the UI: the plugin list, the global settings (plugin options) and run plans all changed. */
  function pluginsChanged(id?: string) {
    const list = plugins.list()
    emit({ type: 'plugins-changed', plugins: list })
    emit({ type: 'settings-changed', settings: fullSettings() })
    emit({ type: 'library-changed' })
    return list.find((p) => p.id === id)!
  }

  function noPlanMessage(title: string, plan: RunPlan): string {
    if (plan.ok) return ''
    if (!plan.platforms.length) return `${title} has no builds to install`
    const blocked = plan.blocked[0]
    if (plan.missing?.length) return `${title} needs ${plan.missing.map((alts) => alts.join(' or ')).join(', ')}: install a plugin that provides it`
    if (blocked?.reason === 'disabled') return `${title} needs the ${blocked.pluginName} plugin, which is disabled`
    if (blocked) return `${title} needs ${blocked.pluginName}: ${blocked.message ?? 'it is not available'}`
    return `${title} is made for ${plan.platforms.map(platformName).join(', ')}: install a plugin that runs it`
  }

  /* ───────────── API ───────────── */

  // Background refresh of catalogs; the UI works from the indexed copies meanwhile.
  let timer: ReturnType<typeof setInterval> | undefined
  const ready = load().then(() => {
    lastSocial = JSON.stringify([settings.social.displayName, settings.social.showLibrary, settings.social.showNowPlaying])
    void syncNetwork()
    const tick = opts.refreshTickMs ?? 60_000
    if (tick <= 0) return
    void refreshDue()
    timer = setInterval(() => void refreshDue(), tick)
    timer.unref?.()
  })

  const api: DiskBackend = {
    ready,
    close() {
      if (timer) clearInterval(timer)
      clearTimeout(pushTimer)
      catalogs.close()
      const net = network
      network = null
      void net?.stop()
    },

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
      // Only the library entry (games/<id>/) goes: the game files are never touched here, so a
      // game kept in place stays in the user's folder and a copied one stays in the library folder.
      const g = must(id)
      if (g.state.install.kind === 'installing') throw new Error(`${g.manifest.title} is being installed`)
      games.delete(id)
      // Save backups (saves/<id>/) are kept on purpose; see docs/storage.md.
      await storage.remove(storage.gameDir(id))
      await saveIndex()
      emit({ type: 'library-changed' })
    },

    async install(id, installOpts) {
      const g = must(id)
      if (g.state.install.kind === 'installing') return clone(g)
      // Installing an installed game again is an update (or a repair to the same version).
      if (isInstalled(g)) return updateGame(id)
      // Re-check plugins first: Wine may have been installed since the last check.
      await plugins.refresh()
      const plan = plugins.resolve(g.manifest)
      if (!plan.ok) throw new Error(noPlanMessage(g.manifest.title, plan))
      const build: GameBuild | undefined = plan.build
      const pluginId = plan.pluginId
      if (!build) throw new Error(`No build of ${g.manifest.title} for this system`)
      formatFor(build, new URL(build.url).pathname)
      queueInstall(id, build, pluginId, Boolean(installOpts?.restoreSaves))
      return clone(g)
    },
    async uninstall(id, { backupSaves }) {
      const g = must(id)
      const st = g.state.install
      if (running.has(id)) throw new Error(`${g.manifest.title} is running`)
      // A failed backup stops the uninstall: the saves may live inside the game folder.
      if (backupSaves && g.manifest.saves?.length) await makeBackup(id, 'before-uninstall')
      if (st.kind === 'installed' || st.kind === 'update-available') {
        // Never delete files outside the library folder (games registered in place).
        if (insideLibrary(st.path)) await storage.remove(st.path)
        const runner = st.runner ? plugins.get(st.runner) : undefined
        await runner?.uninstall?.({ game: g.manifest, installDir: st.path }, plugins.context(st.runner!)).catch((e) => console.warn(`[plugins] uninstall ${id}: ${(e as Error).message}`))
      }
      g.state.install = { kind: 'not-installed' }
      return saveState(g)
    },
    checkGameUpdates,
    updateGame,
    launch,
    async revealInFolder(id) {
      const st = must(id).state.install
      if (st.kind === 'installed' || st.kind === 'update-available') host.reveal(st.path)
    },

    inspectImport: inspect,
    async importGame(req) {
      let g: LibraryGame
      const now = new Date().toISOString()
      // A game uninstalled with "keep in library" gets its files back instead of a second entry.
      const kept = req.useCatalog ? undefined : keptLocalGame(req.title)
      if (req.useCatalog) {
        g = games.get(req.useCatalog.gameId) ?? (await addFromCatalog(req.useCatalog.catalogId, req.useCatalog.gameId))
        g = must(g.state.id)
      } else if (kept) {
        g = kept
      } else {
        const id = uniqueLocalId(`local.${slugify(req.title)}`)
        const { style, seed } = styleForTitle(req.title)
        const manifest: GameManifest = {
          schema: 'launchplay.game/v1',
          id,
          title: req.title,
          description: '',
          developer: req.developer,
          genres: normalizeGenres(req.genres),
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
      g.state.importedFrom = importRecord(req, now)
      if (req.metadata && !req.useCatalog) {
        const { candidate, fields, query } = req.metadata
        const pluginId = plugins.metadataPlugins()[0]?.id
        try {
          if (!pluginId) throw new Error('No game details plugin is enabled')
          const poster = g.manifest.media.poster
          await attachMetadata(g, candidate, fields, query, pluginId)
          // What the user saw in the dialog wins over the result.
          Object.assign(g.manifest, { title: req.title, developer: req.developer, genres: req.genres.length ? normalizeGenres(req.genres) : g.manifest.genres })
          if (req.poster) g.manifest.media.poster = poster
        } catch (e) {
          console.warn(`[metadata] import ${g.state.id}: ${(e as Error).message}`)
        }
      }
      try {
        await installFromDisk(g, req)
        if (req.restoreSaves) await restoreLatest(g.state.id)
      } catch (e) {
        if (g.state.manifestUrl === 'local:' && !kept) {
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
    async takeOpenLink() {
      return null // handled by the Electron main process
    },
    async revealPath(path) {
      host.reveal(path)
    },

    async saveLocations(id) {
      const g = must(id)
      return resolveLocations(g.manifest.saves, platform, dirs, installPath(g)).map((l) => l.root)
    },
    async listSaveBackups(id) {
      return (await readBackups(id)).map(publicBackup)
    },
    async backupSaves(id, note) {
      const b = await makeBackup(id, 'manual', note)
      if (!b) throw new Error('No save files found yet')
      return b
    },
    restoreSaves: restore,
    async deleteSaveBackup(id, backupId) {
      await storage.remove(join(backupsDir(id), safeSegment(backupId)))
      emit({ type: 'saves-changed', id })
    },

    async listCatalogs() {
      return catalogs.list()
    },
    async addCatalog(url) {
      let src
      try {
        src = await catalogs.add(url)
      } catch (e) {
        // A folder or a repository: look for its catalog.json; a game link is told so.
        const found = await detectLink(opts.fetch, url).catch(() => null)
        if (found?.kind === 'game') throw new Error(`This link is a game, not a catalog: add it with Add game → Link to a game or catalog`, { cause: e })
        if (found?.kind !== 'catalog' || found.url === url) throw e
        src = await catalogs.add(found.url)
      }
      emit({ type: 'catalogs-changed' })
      return src
    },
    syncCatalog: (id) => sync(id),
    async removeCatalog(id) {
      await catalogs.remove(id)
      emit({ type: 'catalogs-changed' })
    },
    async getCatalog(id) {
      return catalogs.get(id)
    },
    previewCatalog: (url) => catalogs.preview(url),
    async previewCatalogGame(catalogId, gameId) {
      const entry = catalogs.entry(catalogId, gameId)
      if (!entry) throw new Error(`Game ${gameId} is not in catalog ${catalogId}`)
      return previewEntry(entry, { catalogId })
    },
    addFromCatalog,

    async inspectLink(input) {
      const found = await detectLink(opts.fetch, input)
      if (found.kind === 'catalog') return { kind: 'catalog', preview: await catalogs.preview(found.url, LINK_PREVIEW_GAMES) }
      return { kind: 'game', link: found.link, preview: await previewEntry(found.entry, { link: found.link }) }
    },
    async previewLinkGame(link) {
      return previewEntry(await linkEntry(opts.fetch, link), { link })
    },
    addFromLink,

    async getSettings() {
      return fullSettings()
    },
    async updateSettings(patch) {
      const { catalogs: _ignored, dataPath: _fixed, plugins: _own, ...rest } = patch
      settings = { ...settings, ...rest }
      await saveSettings(storage, settings)
      const s = fullSettings()
      host.applySettings?.(s)
      emit({ type: 'settings-changed', settings: s })
      if (patch.social) {
        void syncNetwork()
        socialChanged()
      }
      return s
    },
    async setTheme(theme) {
      await api.updateSettings({ theme })
    },

    async pickFile() {
      return null // handled by the Electron main process
    },

    async listPlugins() {
      return plugins.list()
    },
    async setPluginEnabled(id, enabled) {
      await plugins.setEnabled(id, enabled)
      return pluginsChanged(id)
    },
    async updatePluginConfig(id, patch) {
      await plugins.updateConfig(id, patch)
      return pluginsChanged(id)
    },
    async installPlugin(path) {
      const info = await plugins.installFrom(path)
      return pluginsChanged(info.id)
    },
    async removePlugin(id) {
      await plugins.remove(id)
      pluginsChanged()
    },
    async refreshPlugins() {
      await plugins.refresh()
      pluginsChanged()
      return plugins.list()
    },

    async searchMetadata(query) {
      const list = plugins.metadataPlugins()
      if (!list.length) throw new Error('No game details plugin is enabled')
      const answers = await Promise.all(list.map(({ id, plugin }) => plugin.searchMetadata!(query, plugins.context(id))))
      return { results: answers.flatMap((a) => a.results), sources: answers.flatMap((a) => a.sources) }
    },
    async applyMetadata(id, candidate, { fields, query }) {
      const g = must(id)
      const pluginId = g.state.metadata?.template === candidate.source.template ? g.state.metadata.pluginId : metadataPluginFor().id
      await attachMetadata(g, candidate, fields, query, pluginId)
      await storage.writeJson(join(storage.gameDir(id), 'manifest.json'), g.manifest)
      emit({ type: 'library-changed' })
      return saveState(g)
    },
    async refreshMetadata(id) {
      const link = must(id).state.metadata
      if (!link) throw new Error('The game has no linked details source')
      const { id: pluginId, plugin } = metadataPluginFor(link.pluginId)
      return (await plugin.lookupMetadata?.(link, plugins.context(pluginId))) ?? null
    },
    async unlinkMetadata(id) {
      const g = must(id)
      delete g.state.metadata
      await storage.remove(metadataFile(id))
      return saveState(g)
    },

    getIdentity: identity,
    createShare,
    async saveShareFile() {
      return null // handled by the Electron main process
    },
    openShare,
    listFriends: async () => (await friends.list()).map(withLive),
    async listFriendRequests() {
      return [...requests.values()]
    },
    async acceptFriendRequest(peerId) {
      const r = requests.get(peerId)
      if (!r) throw new Error('This friend request is gone')
      return addFriend(peerId, r.displayName)
    },
    async declineFriendRequest(peerId) {
      requests.delete(peerId)
      declined.add(peerId)
      friendsChanged()
    },
    async getInvite() {
      const me = await identity()
      return inviteLink(me.peerId, me.displayName)
    },
    addFriend,
    async renameFriend(peerId, name) {
      await friends.rename(peerId, name)
      friendsChanged()
      return withLive((await friends.get(peerId))!)
    },
    async removeFriend(peerId) {
      await friends.remove(peerId)
      network?.disconnect(peerId)
      online.delete(peerId)
      awaiting.delete(peerId)
      friendsChanged()
    },
    async friendLibrary(peerId) {
      const share = await friends.library(peerId)
      return share ? { share, verified: verifyShare(share), friend: true } : null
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
