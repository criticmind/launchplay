import type {
  AppSettings,
  Catalog,
  CatalogGamePreview,
  CatalogPreview,
  CatalogSource,
  Friend,
  FriendRequest,
  GameId,
  GameLink,
  GameUpdateCheck,
  ImportCandidate,
  ImportRequest,
  LibraryGame,
  LinkTarget,
  PeerIdentity,
  SaveBackup,
  ShareExport,
  SharedLibrary,
  ThemePreference
} from './types'
import type { MetadataCandidate, MetadataField, MetadataQuery, MetadataSearchResult } from './metadata'
import type { PluginInfo } from './plugins'
import type { UpdateStatus } from './updates'

/**
 * Bridge between the renderer (UI) and the main process (disk, downloads, processes).
 * In Electron the preload exposes it as `window.launchplay`.
 * In a plain browser (UI dev / screenshots) the renderer falls back to the same mock backend.
 */
export interface LaunchPlayApi {
  // Library
  listGames(): Promise<LibraryGame[]>
  getGame(id: GameId): Promise<LibraryGame | null>
  setFavorite(id: GameId, favorite: boolean): Promise<LibraryGame>
  setHidden(id: GameId, hidden: boolean): Promise<LibraryGame>
  removeFromLibrary(id: GameId): Promise<void>

  // Install / run
  /** Queues an install; with restoreSaves, the latest save backup is restored once it finishes. */
  install(id: GameId, opts?: { restoreSaves?: boolean }): Promise<LibraryGame>
  uninstall(id: GameId, opts: { backupSaves: boolean }): Promise<LibraryGame>
  /**
   * Re-reads the metadata of one game, or of every installed game, from its catalog, link or
   * manifest, and marks the games whose manifest has another version (update-available).
   */
  checkGameUpdates(id?: GameId): Promise<GameUpdateCheck>
  /**
   * Queues the update of an installed game to the manifest's version: the build's `update`
   * command when it has one for this host, otherwise a new download that replaces the old files.
   */
  updateGame(id: GameId): Promise<LibraryGame>
  launch(id: GameId): Promise<LibraryGame>
  revealInFolder(id: GameId): Promise<void>

  // Import from disk: inspect what was dropped, then install it like a catalog game
  inspectImport(path: string, hint?: { name: string; sizeBytes?: number; isDirectory?: boolean }): Promise<ImportCandidate>
  importGame(request: ImportRequest): Promise<LibraryGame>
  /** Native open dialog (Electron only). Returns null when cancelled. */
  pickImportPath(kind: 'file' | 'folder'): Promise<string | null>
  /** Native folder picker (Electron only), e.g. for the library folder. Returns null when cancelled. */
  pickFolder(title: string): Promise<string | null>
  /** Native file picker (Electron only), e.g. for a path option of a plugin. Returns null when cancelled. */
  pickFile(title: string, extensions?: string[]): Promise<string | null>
  /** Shows a file or folder in the system file manager. */
  revealPath(path: string): Promise<void>

  // Saves
  /** Save folders of the game on this machine (variables expanded). */
  saveLocations(id: GameId): Promise<string[]>
  listSaveBackups(id: GameId): Promise<SaveBackup[]>
  backupSaves(id: GameId, note?: string): Promise<SaveBackup>
  restoreSaves(id: GameId, backupId: string): Promise<void>
  deleteSaveBackup(id: GameId, backupId: string): Promise<void>

  // Catalogs
  listCatalogs(): Promise<CatalogSource[]>
  /** Connects a catalog by URL (http, https, file or a local path). Rejects when it cannot be fetched or parsed. */
  addCatalog(url: string): Promise<CatalogSource>
  /** Re-fetches a catalog and refreshes the manifests and media of library games from it. */
  syncCatalog(id: string): Promise<CatalogSource>
  removeCatalog(id: string): Promise<void>
  getCatalog(id: string): Promise<Catalog | null>
  /** Fetches a catalog without connecting it (e.g. one listed by another catalog), with its first games. */
  previewCatalog(url: string): Promise<CatalogPreview>
  /** Reads a catalog game's metadata without adding it to the library, for the game preview. */
  previewCatalogGame(catalogId: string, gameId: GameId): Promise<CatalogGamePreview>
  addFromCatalog(catalogId: string, gameId: GameId): Promise<LibraryGame>

  // Links: a manifest, a game folder, a GitHub repository, or a catalog file (docs/catalogs.md#adding-by-link)
  /** Tells what a link points to (a game or a catalog) and reads it for a preview. Nothing is saved. */
  inspectLink(url: string): Promise<LinkTarget>
  /** Reads a game from a link (e.g. one game of a catalog that is not connected) for the game preview. */
  previewLinkGame(link: GameLink): Promise<CatalogGamePreview>
  /** Adds a game by its link without connecting a catalog. Its metadata is re-read from the link later. */
  addFromLink(link: GameLink): Promise<LibraryGame>

  // Settings
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  setTheme(theme: ThemePreference): Promise<void>

  // Plugins: installers/runners for other platforms (docs/plugins.md)
  listPlugins(): Promise<PluginInfo[]>
  setPluginEnabled(id: string, enabled: boolean): Promise<PluginInfo>
  /** Changes options by dotted key ({"desktop.enabled": true}); null resets one to its default. Checked against the plugin's schema. */
  updatePluginConfig(id: string, patch: Record<string, unknown>): Promise<PluginInfo>
  /** Installs an external plugin from a folder with plugin.json (or the file itself); replaces one with the same id. */
  installPlugin(path: string): Promise<PluginInfo>
  removePlugin(id: string): Promise<void>
  /** Re-checks plugins (e.g. after installing Wine). */
  refreshPlugins(): Promise<PluginInfo[]>

  // Game details lookup through metadata plugins (docs/metadata.md)
  /** Searches every enabled metadata plugin's sources. Rejects when no metadata plugin is enabled. */
  searchMetadata(query: MetadataQuery): Promise<MetadataSearchResult>
  /** Puts the chosen parts of a result into the game and remembers the source, so it can be refreshed. */
  applyMetadata(id: GameId, candidate: MetadataCandidate, opts: { fields: MetadataField[]; query: string }): Promise<LibraryGame>
  /** Fetches the game's result again from the source it came from; null when the source no longer has it. */
  refreshMetadata(id: GameId): Promise<MetadataCandidate | null>
  /** Forgets where the details came from (the details stay). */
  unlinkMetadata(id: GameId): Promise<LibraryGame>

  // Updates of LaunchPlay itself from GitHub Releases (docs/updates.md)
  getUpdateStatus(): Promise<UpdateStatus>
  /** Asks GitHub for a newer release now. Errors end up in the status, the promise does not reject. */
  checkForUpdates(): Promise<UpdateStatus>
  /** Downloads the newest release, checks it, installs it and restarts LaunchPlay. Progress comes as update-changed events. */
  installUpdate(): Promise<void>

  // Friends (docs/friends.md)
  /** This launcher's identity. Its key is made on first use and stays in peers/ on this computer. */
  getIdentity(): Promise<PeerIdentity>
  /** The library as a signed share: links to connected catalogs and games, never files. */
  createShare(): Promise<ShareExport>
  /** Saves the share as a .lpshare file through the native save dialog (Electron only). Null when cancelled. */
  saveShareFile(): Promise<string | null>
  /** Opens a share from its link, its JSON text or a .lpshare file path, and checks its signature. */
  openShare(input: string): Promise<SharedLibrary>
  listFriends(): Promise<Friend[]>
  /** launchplay://friend/<peerId>?name=…: what a friend pastes into Add friend. */
  getInvite(): Promise<string>
  /** Adds a friend by their invite link or id. `name` is used when the invite has none. */
  addFriend(invite: string, name?: string): Promise<Friend>
  /** Launchers that added this one and connected, waiting to be added back. */
  listFriendRequests(): Promise<FriendRequest[]>
  acceptFriendRequest(peerId: string): Promise<Friend>
  /** Ignores the request until LaunchPlay restarts. */
  declineFriendRequest(peerId: string): Promise<void>
  /** Gives a friend another name here; null goes back to their own. */
  renameFriend(peerId: string, name: string | null): Promise<Friend>
  /** Removes a friend and the library they shared. */
  removeFriend(peerId: string): Promise<void>
  /** The last library the friend shared, kept on this computer. */
  friendLibrary(peerId: string): Promise<SharedLibrary | null>

  // Environment
  platform(): Promise<NodeJS.Platform | 'web'>
  /**
   * The link LaunchPlay was opened with (launchplay://open?url=…, docs/badges.md), once: later
   * calls return null. Links that arrive while the app runs come as open-link events.
   */
  takeOpenLink(): Promise<string | null>

  /** Push events from the backend (install progress, library changes). Returns unsubscribe. */
  onEvent(listener: (event: ApiEvent) => void): () => void
}

export type ApiEvent =
  | { type: 'game-updated'; game: LibraryGame }
  | { type: 'library-changed' }
  | { type: 'settings-changed'; settings: AppSettings }
  | { type: 'catalogs-changed' }
  /** Games whose process is running right now. */
  | { type: 'running-changed'; running: GameId[] }
  /** Save backups of a game changed (backup made after a session, before uninstall, …). */
  | { type: 'saves-changed'; id: GameId }
  /** Plugins were installed, removed, enabled, configured or re-checked. */
  | { type: 'plugins-changed'; plugins: PluginInfo[] }
  /** A background install finished; `error` is set when it failed. */
  | { type: 'install-finished'; id: GameId; error?: string; /** Set when an installed game was updated. */ update?: { from: string; to: string } }
  /** New version found, download progress, errors of the app updater. */
  | { type: 'update-changed'; update: UpdateStatus }
  /** LaunchPlay was asked to open a game or catalog link from a web page or badge (launchplay://). */
  | { type: 'open-link'; url: string }
  /** Friends were added, removed or renamed, shared a library, came online or went offline. */
  | { type: 'friends-changed' }

/** Methods served by the app updater in main (src/main/updater.ts), not by the library backend. */
export const UPDATER_METHODS = ['getUpdateStatus', 'checkForUpdates', 'installUpdate'] as const
export type UpdaterApi = Pick<LaunchPlayApi, (typeof UPDATER_METHODS)[number]>
/** What the library backend (disk or mock) implements. */
export type BackendApi = Omit<LaunchPlayApi, keyof UpdaterApi>

export const API_CHANNEL = 'launchplay:api'
export const API_EVENT_CHANNEL = 'launchplay:event'
export type ApiMethod = Exclude<keyof LaunchPlayApi, 'onEvent'>
