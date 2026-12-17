/**
 * LaunchPlay data model.
 *
 * Three layers:
 *  1. Remote: a Catalog (JSON by URL) lists games; each entry points to a GameManifest
 *     hosted on GitHub or any file server.
 *  2. Local storage: everything we know about a game (manifest copy, media, user state,
 *     save backups) lives on disk under the app data folder — see docs/storage.md.
 *  3. Friends: LibraryShare documents (signed lists of catalog and game links) go from one
 *     launcher to another, never game binaries (docs/friends.md).
 */

import type { LanguagePreference } from './languages'
import type { MetadataCandidate, MetadataField, MetadataLink } from './metadata'
import type { InstallMethod, PluginSettings, RunPlan } from './plugins'

export type ISODate = string
export type Url = string
/** Stable id, reverse-DNS style is recommended: "dev.studio.game-name". */
export type GameId = string

/* ───────────────────────── Remote: catalog ───────────────────────── */

/**
 * A connected catalog as the UI sees it: the source's own description plus its games.
 * The document itself (launchplay.catalog/v2, or v1) is described in docs/catalogs.md;
 * catalogs are kept in the local index (index.db) and refreshed in the background.
 */
export interface Catalog {
  schema: 'launchplay.catalog/v2'
  id: string
  name: string
  description?: string
  info: CatalogInfo
  updatedAt: ISODate
  games: CatalogEntry[]
  /** Other catalogs this one recommends; the user can preview and connect them. */
  catalogs?: CatalogRef[]
}

/** A catalog fetched for a look before connecting it (previewCatalog). */
export interface CatalogPreview {
  url: Url
  catalog: Catalog
  /** All games in the catalog; catalog.games holds only the first few. */
  gameCount: number
  /** Id of the connected source with this URL, when it is already connected. */
  connectedId?: string
}

/** A catalog game looked at before adding it (previewCatalogGame): its metadata and how it would run here. */
export interface CatalogGamePreview {
  /** Connected catalog the game is listed in; absent for a game opened by a link (`link`). */
  catalogId?: string
  /** The link the game was opened by, when it is not in a connected catalog. */
  link?: GameLink
  manifest: GameManifest
  /** Build and plugin that would install and run it on this machine. */
  run: RunPlan
  /** Whether that build runs a setup step (installer, script) after downloading. */
  setup: boolean
}

/**
 * A game added by a link rather than through a connected catalog: a manifest file, a game folder
 * (meta.json…), a GitHub repository folder, or one game of a catalog that is not connected.
 * Kept in the game's state, so its metadata is read again from the same place later.
 */
export interface GameLink {
  /** The link as given (normalized): a URL, a local path as file: URL, or a GitHub reference. */
  url: Url
  /** Set when `url` is a catalog: the game in it. */
  gameId?: GameId
}

/** What a pasted link points to (inspectLink): one game, or a catalog that can be connected or picked from. */
export type LinkTarget =
  | { kind: 'game'; link: GameLink; preview: CatalogGamePreview }
  | { kind: 'catalog'; preview: CatalogPreview }

/** A catalog listed by another catalog (the `catalogs` array of the document). */
export interface CatalogRef {
  url: Url
  name: string
  description?: string
  /** Square icon. */
  icon?: Url
  /** Cover for the catalog card (2:3 or square works; shown cropped). */
  poster?: Url
}

/** What a catalog says about itself: the `source` object of the document. */
export interface CatalogInfo {
  name: string
  description?: string
  /** Square icon, cached locally (lp-media:) once synced. */
  icon?: Url
  /** Cover for catalog cards and the preview. */
  poster?: Url
  /** Wide background picture for the catalog page and the preview. */
  banner?: Url
  homepage?: Url
  links?: CatalogLink[]
  maintainer?: { name: string; url?: Url; email?: string }
  license?: string
  /** How often the catalog wants to be re-fetched, in seconds (the launcher clamps it). */
  refresh?: number
}

export interface CatalogLink {
  title: string
  url: Url
  /** Picks the icon: "website", "github", "discord", "telegram", "donate", "rss", … or anything else. */
  kind?: string
}

export interface CatalogEntry {
  id: GameId
  /** Where the game's metadata comes from. */
  ref: GameRef
  /** Optional denormalized fields, so the catalog can be browsed before metadata is fetched. */
  title?: string
  /** Titles in other languages, by locale ("ru", "pt-BR"); from the entry or the game's `locales`. */
  titles?: Record<string, string>
  poster?: Url
  genres?: string[]
  /** Security scan claims made by the catalog. Never verified by LaunchPlay. */
  security?: SecurityClaim[]
  /** Why the game's metadata could not be read on the last sync; it is tried again on the next one. */
  unresolved?: string
  /** sha256 of the game's builds, read while syncing, so claims can be matched before the game is added. */
  buildHashes?: string[]
}

/**
 * Where a catalog entry's metadata lives:
 * - manifest: a manifest file (JSON, YAML or TOML) at a URL;
 * - inline: the full manifest is in the catalog itself (CatalogEntry.ref.game);
 * - folder: a folder URL with meta.{json,yaml,yml,toml} and the game's files next to it;
 * - github: the same folder in a GitHub repository (owner/repo[/path][@ref]).
 * Links inside the metadata are resolved against the folder (or the catalog, for inline).
 */
export type GameRef =
  | { kind: 'manifest'; url: Url }
  | { kind: 'inline'; base: Url; game: Record<string, unknown> }
  | { kind: 'folder'; url: Url; meta?: string }
  | { kind: 'github'; repo: string; path: string; ref?: string; url: Url; meta?: string }

/**
 * "This was scanned and found clean": a claim by the catalog (or the manifest's author).
 * LaunchPlay shows it, but does not check it; the UI says so.
 */
export interface SecurityClaim {
  /** Who scanned: "VirusTotal", "ClamAV", "Manual review", … */
  scanner: string
  result: 'clean' | 'warning' | 'malicious'
  scannedAt?: ISODate
  /** Link to the scan report. */
  report?: Url
  /** Hash of the file that was scanned; when no build has this hash, the claim does not apply. */
  sha256?: string
  note?: string
}

/** A catalog the user has connected (kept in the local index, index.db). */
export interface CatalogSource {
  id: string
  url: Url
  /** "file" for a local file (re-read when it changes), "remote" for http(s). */
  kind: 'remote' | 'file'
  name: string
  /** Cached icon of the catalog, when it has one. */
  icon?: Url
  enabled: boolean
  lastSyncedAt?: ISODate
  /** When the next background refresh is due. */
  nextSyncAt?: ISODate
  gameCount: number
  status: 'ok' | 'syncing' | 'error'
  error?: string
}

/* ───────────────────────── Remote: game manifest ───────────────────────── */

/** Per-game manifest. Schema: docs/examples/manifest.example.json */
export interface GameManifest {
  schema: 'launchplay.game/v1'
  id: GameId
  title: string
  tagline?: string
  /**
   * Description in Markdown. When `descriptionFile` is set, this is the text read from that
   * file (the manifest's own `description` stays only as a fallback when the file cannot be read).
   */
  description: string
  /** Link to a Markdown file with the description, as resolved against the manifest. */
  descriptionFile?: Url
  /**
   * Title, tagline and description in other languages, by locale: "ru", "de", "pt-BR", "zh-Hant".
   * The top-level fields are the default. See docs/game-metadata.md, "Languages".
   */
  locales?: Record<string, GameText>
  developer: string
  publisher?: string
  releaseDate?: ISODate
  genres: string[]
  tags?: string[]
  ageRating?: string
  players?: { min: number; max: number; online?: boolean }
  website?: Url
  media: GameMedia
  /** Builds per platform. The launcher picks the one for the current OS. */
  builds: GameBuild[]
  /** Where the game keeps its save files, so we can back them up and restore them. */
  saves?: SaveLocation[]
  /** Security scan claims of the catalog or the manifest's author; shown, never trusted. */
  security?: SecurityClaim[]
}

/** A manifest's texts in one language. Any field left out falls back to the default one. */
export interface GameText {
  title?: string
  tagline?: string
  /** Markdown; read from `descriptionFile` when that is set. */
  description?: string
  descriptionFile?: Url
}

export interface GameMedia {
  /** 2:3 portrait cover. */
  poster: Url
  /** 16:9 wide art for hero banners and detail page backdrop. */
  hero: Url
  /** Transparent title logo drawn over the hero. */
  logo?: Url
  screenshots: Url[]
  videos?: { title: string; url: Url; thumbnail?: Url }[]
  /** Dominant color used for UI tinting while art loads. */
  accentColor?: string
}

/** Desktop OS: where the launcher runs, and the native platforms of games. */
export type Platform = 'macos' | 'windows' | 'linux'

export interface GameBuild {
  /**
   * The system the build is made for: a desktop OS, or any other platform id such as
   * "dos", "sega-genesis" or "ps1" (see PLATFORM_NAMES in plugins.ts). Builds for another
   * system than the host run through a plugin that supports it (Wine, an emulator).
   */
  platform: Platform | (string & {})
  /**
   * How to install it: "archive" (unpack .zip/.tar), "file" (keep the single downloaded file:
   * an executable, a ROM, a disc image) or a method a plugin adds. Default: guessed from the URL.
   */
  install?: InstallMethod
  /** Id of the plugin preferred for this build, when several could run it. */
  runner?: string
  /**
   * Launch scenarios by host: "macos", "macos-arm64", "linux-x64", "windows", or "*" for any.
   * The most specific key for the machine wins and overrides executable/args of the build.
   * See docs/plugins.md, "Launch scenarios".
   */
  launch?: Record<string, LaunchScenario>
  /**
   * Setup that runs once after the build is downloaded and unpacked, by host like `launch`:
   * an installer (setup.exe /S), a script (scripts/install.sh) or anything else that must run
   * before the first start. Same fields as a launch scenario; the setup must exit with code 0.
   */
  setup?: Record<string, LaunchScenario>
  /**
   * How an installed copy is brought to this build's version, by host like `launch`: the game's
   * own updater or a patch script, run in the current install folder instead of downloading the
   * whole build again. Without an entry for this host, an update downloads the build and replaces
   * the old files (saves under {installDir} are carried over). See docs/plugins.md, "Updates".
   */
  update?: Record<string, LaunchScenario>
  arch?: 'x64' | 'arm64' | 'universal'
  version: string
  /** Archive or installer. Can be a GitHub release asset, HTTP URL, or later a magnet/P2P link. */
  url: Url
  sizeBytes: number
  sha256?: string
  /** Executable (or ROM / disc image for emulators) relative to the install folder. */
  executable: string
  args?: string[]
  /** Security scan claims for this build's file. */
  security?: SecurityClaim[]
}

/** How a build starts on one kind of host. Every field is optional. */
export interface LaunchScenario {
  /**
   * Plugins that must be installed and ready, by id or alias ("wine"). Each entry is required;
   * an entry that is a list means "one of these", in order of preference: [["wine", "whisky"]].
   */
  requires?: (string | string[])[]
  /**
   * Who starts the game: "direct" (LaunchPlay runs the executable or script itself, with the
   * required plugins' environment such as LP_WINE and WINEPREFIX), or a plugin id or alias that
   * runs it ("wine"). Default: chosen by the build's platform, as without a scenario.
   */
  runner?: string
  /** Relative to the install folder. Default: the build's executable. */
  executable?: string
  /** A list, or a command-line string split like a shell does. {installDir}, {home}, {appData}, {documents} are substituted. */
  args?: string[]
  env?: Record<string, string>
  /** Working folder, relative to the install folder. Default: the executable's folder. */
  cwd?: string
  /** Per-game option values for plugins, by plugin id or alias; only options marked perGame apply. */
  plugins?: Record<string, { config?: Record<string, unknown> }>
}

export interface SaveLocation {
  platform: Platform | 'all'
  /** Path with variables: {home}, {appData}, {documents}, {installDir}. Globs allowed. */
  path: string
}

/* ───────────────────────── Local: library state ───────────────────────── */

export type InstallState =
  | { kind: 'not-installed' }
  | { kind: 'installing'; progress: number; bytesPerSec?: number; /** "setup" while the build's setup runs. */ step?: 'download' | 'setup' | 'update'; /** Set while an installed game is being updated. */ from?: string }
  | ({ kind: 'installed'; version: string; path: string; sizeBytes: number; installedAt: ISODate } & InstalledWith)
  | ({ kind: 'update-available'; version: string; latest: string; path: string; sizeBytes: number; installedAt: ISODate } & InstalledWith)

/** Result of looking for new versions of library games (checkGameUpdates). */
export interface GameUpdateCheck {
  checkedAt: ISODate
  /** How many games were looked at. */
  checked: number
  /** Games that have a new version now. */
  updates: GameId[]
  /** Games whose metadata could not be read, with the reason. */
  failed: { id: GameId; error: string }[]
}

/** Which plugin installed the game and for which platform, so it launches the same way. Absent: native. */
export interface InstalledWith {
  runner?: string
  platform?: string
}

/** games/<id>/state.json — user-specific state for one game. */
export interface GameState {
  id: GameId
  /** Catalog this game came from; null when imported from a local file or a friend link. */
  catalogId: string | null
  /** Remote manifest URL, or `local:` for games imported from disk (manifest lives in games/<id>/). */
  manifestUrl: Url
  /** Set for games imported from a local file or folder. */
  importedFrom?: ImportedFrom
  /** Set for games added by a link (a manifest, game folder, repository or catalog game), to refresh them. */
  link?: GameLink
  addedAt: ISODate
  favorite: boolean
  lastPlayedAt?: ISODate
  playtimeMinutes: number
  install: InstallState
  /** Hidden from Home and Library, but kept on disk. */
  hidden?: boolean
  /** Where the game's details came from when they were looked up (docs/metadata.md), to refresh them. */
  metadata?: MetadataLink
}

/** What the UI works with: manifest + local state + resolved local media paths. */
export interface LibraryGame {
  manifest: GameManifest
  state: GameState
  /** How the game installs and runs on this machine (which build, which plugin). Set by the backend. */
  run?: RunPlan
}

/* ───────────────────────── Local: import from disk ───────────────────────── */

/**
 * What the user dropped or picked: an archive, an installer, a single executable,
 * a macOS .app bundle, a folder with an already unpacked game, or a console ROM.
 */
export type ImportKind = 'archive' | 'installer' | 'executable' | 'app-bundle' | 'folder' | 'rom'

/** How a game was added from disk (state.json `importedFrom`). */
export interface ImportedFrom {
  path: string
  kind: ImportKind
  importedAt: ISODate
  /**
   * `copy`: the files were copied or unpacked into the library folder. `in-place`: the game
   * runs from `path` and LaunchPlay never deletes those files. Older entries may lack it.
   */
  mode?: 'copy' | 'in-place'
  /**
   * The import came from installer files (an archive or an installer) that can install the game
   * again, rather than from a plain copy of the game (a folder, an executable or an .app).
   * Older entries may lack it.
   */
  hasInstallFiles?: boolean
}

/** Result of inspecting a dropped path, before anything is copied. */
export interface ImportCandidate {
  path: string
  name: string
  kind: ImportKind
  sizeBytes: number
  /** Executables found inside (folder/archive), relative paths. First is the best guess. */
  executables: string[]
  /**
   * The system the files are for, when they are not for this computer: a console ROM
   * ("snes", "sega-genesis"…), alone or as the only ROM in an archive. Absent: the host OS.
   */
  platform?: string
  /** Suggested metadata, guessed from the file name and embedded info. */
  suggested: { id: GameId; title: string; developer?: string; version?: string }
  /** A catalog game that looks like the same game: its manifest can be used instead of a hand-made one. */
  catalogMatch?: { catalogId: string; entry: CatalogEntry }
  /** Save backups that already exist for the suggested id (e.g. the game was installed before). */
  existingBackups: number
}

/** What the user confirmed in the import dialog. */
export interface ImportRequest {
  path: string
  kind: ImportKind
  /** Use the matched catalog manifest instead of building a local one. */
  useCatalog?: { catalogId: string; gameId: GameId }
  title: string
  developer: string
  genres: string[]
  version: string
  executable: string
  /** The system the game is for (a ROM's console); default: this computer's OS. */
  platform?: string
  /** Data URL or file path of a chosen poster; generated when omitted. */
  poster?: string
  /** Copy/extract into the library folder (default), or register the folder where it is. */
  mode: 'copy' | 'in-place'
  restoreSaves: boolean
  favorite: boolean
  /**
   * A metadata search result the user picked: its description, art and videos are added to
   * the game. title, developer, genres and poster of the request still win (the user saw and
   * could edit them).
   */
  metadata?: { candidate: MetadataCandidate; fields: MetadataField[]; query: string }
}

/* ───────────────────────── Local: save backups ───────────────────────── */

/** saves/<gameId>/<backupId>/backup.json */
export interface SaveBackup {
  id: string
  gameId: GameId
  createdAt: ISODate
  reason: 'manual' | 'before-uninstall' | 'auto' | 'before-restore' | 'before-update'
  gameVersion?: string
  sizeBytes: number
  fileCount: number
  note?: string
}

/* ───────────────────────── Settings ───────────────────────── */

export type ThemePreference = 'system' | 'light' | 'dark'

/** settings.json */
export interface AppSettings {
  theme: ThemePreference
  /** 'system' follows the OS language, English when it is not supported. */
  language: LanguagePreference
  /** Where game files are installed. */
  libraryPath: string
  /** Where metadata, media cache and save backups live (app data). */
  dataPath: string
  catalogs: CatalogSource[]
  saves: {
    backupBeforeUninstall: boolean
    autoBackupAfterSession: boolean
    restoreOnInstall: 'ask' | 'always' | 'never'
    keepBackups: number
  }
  launch: {
    minimizeOnLaunch: boolean
    closeToTray: boolean
    startAtLogin: boolean
  }
  downloads: {
    maxConcurrent: number
    limitKbps: number | null
  }
  /** New versions of installed games (docs/plugins.md, "Updates"). */
  gameUpdates: {
    /** Install a new version as soon as it is found (after the game is closed, when it runs). */
    autoInstall: boolean
  }
  /** Updates of LaunchPlay itself from GitHub Releases (docs/updates.md). */
  updates: {
    /** Look for a new version at start and every few hours. */
    autoCheck: boolean
    /** Offer pre-releases (betas) too. */
    prerelease: boolean
  }
  /** Friends (docs/friends.md). */
  social: {
    /** Name friends see; the OS user name when empty. */
    displayName: string
    /** Connected friends get the library (its links) and its updates. */
    showLibrary: boolean
    /** Connected friends see which game is running. Off by default. */
    showNowPlaying: boolean
    /** Connect to friends directly over the internet (HyperDHT). */
    directConnections: boolean
    /** Also find friends on the local network (mDNS). */
    localNetwork: boolean
  }
  /**
   * Every installed plugin's state and options, keyed by plugin id. This is the global
   * settings context that plugins read each other's configuration from. Changed through
   * setPluginEnabled / updatePluginConfig, never through updateSettings.
   */
  plugins: Record<string, PluginSettings>
}

/* ───────────────────────── Friends: library shares (docs/friends.md) ───────────────────────── */

/** Public identity of a launcher instance. Keys are generated locally; no account server. */
export interface PeerIdentity {
  /** The ed25519 public key in z-base-32 (52 characters). */
  peerId: string
  displayName: string
  /** Picked from the peer id when absent (peerColor). */
  avatarColor?: string
}

/** A friend: a peer id this launcher trusts. `displayName` is the name given here, if any. */
export interface Friend extends PeerIdentity {
  /** The name the friend gives themselves, when it differs from the one given here. */
  ownName?: string
  addedAt: ISODate
  /** Connected right now (direct connection, stage 3). */
  online: boolean
  lastSeenAt?: ISODate
  /** What the friend plays now, when they let friends see it. */
  nowPlaying?: { id: GameId; title: string }
  /** When the last library they shared was made, and how many games it has. */
  libraryAt?: ISODate
  libraryGames?: number
  /** They answered, but have not added this launcher to their friends yet. */
  awaiting?: boolean
}

/** Someone who added this launcher as a friend, connected, and waits to be added back. */
export interface FriendRequest extends PeerIdentity {
  at: ISODate
}

/**
 * A library as it is shared with friends: links to catalogs and games, never game files or
 * saves. Signed by the sender's key. The receiver reads each link exactly like a catalog
 * or a game added by link.
 */
export interface LibraryShare {
  schema: 'launchplay.share/v1'
  from: PeerIdentity
  createdAt: ISODate
  /** Connected catalogs (web links only). */
  catalogs: CatalogRef[]
  games: SharedGame[]
  /** ed25519 signature of the canonical JSON of everything else (base64url). */
  signature?: string
}

/** One game of a share. `link` is where it can be added from: a catalog game or a game link. */
export interface SharedGame {
  link: GameLink
  title: string
  titles?: Record<string, string>
  /** Web link of the cover; absent when the sender has only a local copy. */
  poster?: Url
  genres?: string[]
}

/** A share that was made here, ready to send. */
export interface ShareExport {
  share: LibraryShare
  /** launchplay://share/… */
  link: string
  /** Library games that cannot be shared: added from disk or from a file on this computer. */
  skipped: number
}

/** A share that was opened (from a link, a file or a friend), with the check of its signature. */
export interface SharedLibrary {
  share: LibraryShare
  /** The signature matches the sender's key: nobody changed the list on the way. */
  verified: boolean
  /** The sender is in the friend list (their library is then kept and shown on the Friends page). */
  friend: boolean
}
