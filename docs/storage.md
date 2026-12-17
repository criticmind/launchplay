# LaunchPlay local storage

Everything the launcher knows about a game lives on disk as plain files: JSON plus media, so the folder can be backed up, synced or read by hand. The one exception is the index of connected catalogs, `index.db` (SQLite), which can be rebuilt by connecting the catalogs again ([catalogs.md](catalogs.md)). Types are defined in [`src/shared/types.ts`](../src/shared/types.ts).

The disk backend lives in [`src/main/backend`](../src/main/backend). `LAUNCHPLAY_DATA=/some/folder` points the app at another data folder; `LAUNCHPLAY_MOCK=1` runs the UI on the in-memory mock instead (`make dev-mock`).

## Data folder (`settings.dataPath`)

Defaults to the app's user data folder (`app.getPath('userData')`):
macOS `~/Library/Application Support/LaunchPlay`, Windows `%APPDATA%\LaunchPlay`, Linux `~/.config/LaunchPlay`.

```
LaunchPlay/
├── settings.json                  # AppSettings without catalogs: theme, paths, save policy, downloads,
│                                  #   plugins: { <id>: { enabled, config } } (only changed values)
├── library.json                   # index: [{ id, addedAt }] for ordering and fast startup
├── index.db                       # SQLite index of connected catalogs: sources, sync state, games (catalogs.md)
├── catalogs/
│   └── <catalogId>/
│       └── media/                 # cached posters, icon, cover and banner of the catalog, so catalogs browse offline
├── cache/
│   └── previews/
│       ├── <hash>/                # pictures of the last preview of a catalog that is not connected
│       └── games/<id>/            # pictures of a catalog game opened before adding it
├── games/
│   └── <gameId>/                  # gameId is the stable id from the manifest, e.g. com.emberfall.ashen-crown
│       ├── manifest.json          # GameManifest copy; media links rewritten to local files
│       ├── manifest.source.json   # original metadata as fetched (for diffing on update)
│       ├── state.json             # GameState: favorite, lastPlayedAt, playtime, install, hidden, metadata (details source)
│       ├── install.previous.json  # only while an update runs: the install state to go back to
│       ├── metadata.json          # game details picked from a metadata source, re-applied after catalog updates (metadata.md)
│       └── media/
│           ├── poster.jpg         # 2:3
│           ├── hero.jpg           # 16:9, backdrop for the game page and home
│           ├── logo.png           # optional
│           ├── screenshots/01.jpg …
│           └── videos/            # trailers are cached on demand, not up front
├── saves/
│   └── <gameId>/
│       └── <backupId>/            # backupId = ISO time, e.g. 2026-12-06T20-49-00-123Z
│           ├── backup.json        # SaveBackup + roots: the save locations it was taken from
│           └── files/<n>/         # files matched by the n-th save location, relative to its root
├── plugins/
│   └── <pluginId>/plugin.json     # installed external plugins (docs/plugins.md)
├── plugin-data/
│   └── <pluginId>/                # a plugin's own files, e.g. launchplay.wine/prefixes/<gameId>
├── downloads/                     # temporary archives, removed after extraction
└── peers/
    ├── identity.json              # this launcher's ed25519 key (friends.md); the private key is encrypted with the OS keychain
    ├── friends.json               # friend list: peer ids, names, when added and last heard from
    └── libraries/<peerId>.json    # the last library each friend shared (launchplay.share/v1)
```

## Library folder (`settings.libraryPath`)

Games themselves are installed separately, so they can live on another drive:

```
~/Games/LaunchPlay/
└── <gameId>/                      # extracted build archive; build.executable is launched
```

## Installing and launching

- **Builds and plugins.** Every build is installed and run by a plugin: builds for the current OS by the built-in native plugin, others (Windows games on macOS/Linux, ROMs) by a plugin for their platform, such as Wine or an emulator. The launcher prefers a build for the current OS (exact `arch`, then `universal`, then any), then builds that an installed plugin can run; see [plugins.md](plugins.md). `install.runner` and `install.platform` in `state.json` record which plugin installed the game. Supported formats: `.zip`, `.tar`/`.tar.gz`/`.tgz`/`.tar.xz`/`.tar.bz2`, or a single executable file. `.7z`, `.rar` and installers (`.dmg`, `.msi`, `.pkg`, …) are rejected with a clear message.
- **Install.** The build is downloaded into `downloads/` (speed limit and number of parallel downloads come from `settings.downloads`), checked against `sha256` when the manifest has one, unpacked into `<libraryPath>/<id>.installing/` and only then moved to `<libraryPath>/<id>/`. When an archive wraps everything in one folder and `executable` is inside it, the folder is unwrapped. The executable gets `chmod +x` on macOS and Linux. An install interrupted by quitting starts over.
- **Updates.** When a refreshed manifest has a different build version than the installed one, `install` becomes `update-available` with `latest`, and the game shows **Update**. Updating runs the build's `update` command in the install folder, or downloads the new build while the old folder waits in `<libraryPath>/<id>.previous` (put back if anything fails, saves under `{installDir}` carried over). `games/<id>/install.previous.json` holds the old install state while an update runs, so a quit goes back to the old version. See [plugins.md → Updates](plugins.md#updates).
- **Launch.** `build.executable` is started from the install folder with `build.args`, where `{home}`, `{appData}`, `{documents}` and `{installDir}` are substituted. A macOS `.app` is started with `open -W`; `.bat`/`.cmd` on Windows through `cmd.exe`. The launcher tracks the process: `lastPlayedAt` is set on start and exit, and the session length is added to `playtimeMinutes`. With `launch.minimizeOnLaunch` the window is minimized while a game runs.
- **Uninstall** removes the install folder only when it is inside the library folder; games registered in place are just unregistered.

## Rules

- **Media is always local.** When a game is added, its poster, hero, logo, screenshots and video thumbnails are downloaded into `games/<id>/media/`, and `manifest.json` links to them as `lp-media://local/games/<id>/media/poster.jpg` (a path relative to the data folder, served by the main process). The library looks complete offline. Videos stay remote. An image that fails to download keeps its remote link.
- **Catalogs are indexed.** `index.db` keeps the last good copy of every catalog. Catalogs are refreshed in the background (every hour or as the catalog asks; local files when they change) and with **Refresh**; a failed fetch keeps the old copy and records the error. Refreshing also re-reads the metadata of library games from that catalog and re-caches their media when it changed. See [catalogs.md](catalogs.md).
- **Uninstalling keeps metadata.** `uninstall` removes only the folder in the library and sets `install.kind = 'not-installed'`. The game stays on the shelf with its poster and stats.
- **Saves live apart from the game.** Paths come from `manifest.saves` (entries for this platform or `all`), with `{home}`, `{appData}`, `{documents}` and `{installDir}` substituted. A path is split into a root without wildcards and a pattern (`{appData}/Game/Saves/*` → root `{appData}/Game/Saves`, pattern `*`; `*`, `?` and `**` are supported; a path without wildcards means that file or folder). `backup.json` keeps the root *templates*, so a backup restores into the right folder on another machine or user account.
  - a backup is made only when there are files to copy; a manual backup with nothing to copy reports "No save files found yet";
  - a restore replaces what the pattern matches now with the backup's files;
  - before uninstalling, a backup is made (`reason: 'before-uninstall'`) when `saves.backupBeforeUninstall` is on;
  - after a play session, `reason: 'auto'`, when `saves.autoBackupAfterSession` is on;
  - before a restore, the current files are backed up too (`reason: 'before-restore'`), so a restore can be undone;
  - on install, if backups exist, the launcher asks whether to restore them (`saves.restoreOnInstall`: `ask | always | never`);
  - at most `saves.keepBackups` backups are kept per game; manual backups are never pruned automatically.
- **Remove from library** deletes `games/<id>/`. `saves/<id>/` stays until the user deletes it explicitly.

## Games imported from disk

A game can also be added by dropping a file or folder onto the window, or with **Add game** in the sidebar. Supported inputs (`ImportKind`): an archive (`.zip`, `.7z`, `.tar.gz`, …), an installer (`.msi`, `.dmg`, `.pkg`, …), a single executable (`.exe`, `.AppImage`, …), a macOS `.app` bundle, or a folder with an unpacked game.

The result is stored exactly like a catalog game:

1. `inspectImport(path)` reads the input without copying anything and returns an `ImportCandidate`: kind, size, executables found, a title and version guessed from the name (`rune-miners-v0.4.1-win64.zip` → "Rune Miners", 0.4.1), a matching catalog entry if there is one, and the number of existing save backups for that id.
2. The user confirms or edits the metadata in the import dialog (`ImportRequest`), optionally after picking a result of the game details lookup ([metadata.md](metadata.md)): its description, art and videos are added on import.
3. `importGame(request)`:
   - **Catalog match accepted:** the catalog manifest is used (description, poster, screenshots), only the game files come from disk. The game keeps its catalog id, so existing `saves/<id>/` backups apply.
   - **No match:** a manifest is built locally and written to `games/<id>/manifest.json` with `id = local.<slug>`. The chosen poster (or a generated one) goes to `games/<id>/media/`. `state.json` gets `catalogId: null`, `manifestUrl: "local:"` and `importedFrom: { path, kind, importedAt, mode, hasInstallFiles }`. `mode` is the mode actually used (`copy` or `in-place`); `hasInstallFiles` is true when the game came from installer files (an archive or an installer) rather than a plain copy (a folder, an executable or an `.app`). Entries saved before these fields existed get them on load: `in-place` when the installed folder is outside the library folder, and `hasInstallFiles` from `kind`.
   - Files are copied or extracted into `<libraryPath>/<id>/` with the same install progress as a download. For an archive the executable is detected after unpacking. A folder or `.app` can instead be registered **in place**; then `install.path` points to the original location and nothing is copied.
   - **ROMs.** `inspectImport` recognizes console ROMs by extension and cartridge header: Super Nintendo (`.sfc`, `.smc`, `.swc`, `.fig`, internal header checksum), Genesis / Mega Drive (`.md`, `.gen`, `.smd`, `.bin` with `SEGA` at `0x100`), Master System and Game Gear (`.sms`, `.gg`, `.bin` with `TMR SEGA`; the region code tells them apart). The header wins over the extension. A ROM gets `kind: "rom"` and `platform` (e.g. `snes`); a `.zip` holding exactly one ROM stays an `archive` with that `platform` and the ROM as its executable. The local build is then made for that platform instead of the host OS, so the game runs through the plugin for it (the built-in RetroArch plugin). The dialog shows the console (and lets the user correct it) and which plugin will run the game. A ROM can be kept in place (`install.path` is its folder); copying or keeping a ROM in the library counts as installer files, so it can be installed again.
   - Installers are not run by the launcher: it opens the installer and asks to add the installed folder afterwards.
   - If save backups exist and the user agreed, they are restored after install.

Save backups, favorites and playtime then work the same as for any other game. Removing depends on how the game was added:

- **Kept in place:** the files are the user's, so **Uninstall** is disabled and **Remove from library** is available while the game is installed. It deletes only `games/<id>/` (manifest, state, media); the game folder is never touched.
- **Copied:** **Uninstall** deletes the files in the library folder. Its dialog has **Keep in the library**: on, only the files go and the entry (playtime, details) stays; off, the entry is removed too (`removeFromLibrary`). It is on by default for games that can be installed again (an archive import or a catalog game) and off for a plain copy without installer files (folder, executable, `.app`), which has nothing to install again from. A plain copy kept in the library gets its files back when the game is added from disk again under the same title (`local.<slug>` that is not installed): no second entry is made. Save backups always stay.

A local manifest can later be linked to a catalog entry if one appears.

## Catalog and manifest

- Catalog format, game entries (manifest link, inline game, game folder, GitHub folder), security claims and the local index: [catalogs.md](catalogs.md). Example: [`examples/catalog.example.json`](examples/catalog.example.json).
- A game added by a link (a manifest, game folder, repository, or one game of a catalog that is not connected) has `catalogId: null` and `link: { url, gameId? }` in `state.json`; its metadata is read again from that link ([catalogs.md](catalogs.md#adding-by-link)).
- Links in a catalog are resolved against the catalog URL, and links in a manifest against the manifest (or the game folder), so relative paths work (`"manifest": "games/foo/manifest.json"`, `"poster": "poster.jpg"`). Supported links: `https://`, `http://` and `file://`; a catalog can also be added by a local path.
- Documents are validated on fetch. A manifest needs `id` (inside a game folder the catalog entry supplies it), `title` and `media.poster` (`hero` falls back to the poster). The manifest `id` must match the catalog entry. Builds without a `platform` id, `url` or `executable` are dropped. `install` (`archive` | `file`) and `runner` (a plugin id) are optional; see [plugins.md](plugins.md).
- Working examples in this repository: the demo catalog [`catalog/demo`](../catalog/demo) (`https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/demo/catalog.json`) and the local test catalog [`catalog/test`](../catalog/test).
- Game manifest, for game developers: [game-metadata.md](game-metadata.md) (fields, languages, Markdown descriptions, a prompt for an LLM). Example: [`examples/manifest.example.json`](examples/manifest.example.json): description, genres, developer, media, per-platform builds, save paths and security claims. It can be JSON, YAML or TOML.
- Genres (`genres` in a manifest, a catalog entry or a metadata result) are one list that mixes standard and custom genres; see [Genres](#genres).

A manifest or game folder can live in a GitHub repository, in a release, or on any HTTP server, including a NAS on the local network.

## Genres

`genres` is a plain list of strings. Two kinds of values can be mixed in it:

- **Standard genres** are written as an English slug and shown translated into the UI language: `"rpg"` reads *RPG*, *Rollenspiel*, *角色扮演*… Their English name and a few common aliases are read as the slug too (`"Action"`, `"Role-playing"`, `"Open World"`), and so is a translated name typed in the UI (`"Экшен"`).
- **Custom genres** are any other string, shown exactly as written in every language: `"Soulslike"`, `"Космосим"`.

```json
"genres": ["rpg", "open-world", "Soulslike"]
```

Duplicates in any spelling are merged. The library genre filter shows standard and custom genres in one list.

| Slug | Name | Slug | Name |
| --- | --- | --- | --- |
| `action` | Action | `survival` | Survival |
| `adventure` | Adventure | `horror` | Horror |
| `rpg` | RPG | `stealth` | Stealth |
| `strategy` | Strategy | `roguelike` | Roguelike |
| `tactics` | Tactics | `metroidvania` | Metroidvania |
| `shooter` | Shooter | `arcade` | Arcade |
| `fighting` | Fighting | `rhythm` | Rhythm |
| `platformer` | Platformer | `party` | Party |
| `puzzle` | Puzzle | `card` | Card game |
| `racing` | Racing | `board` | Board game |
| `sports` | Sports | `visual-novel` | Visual novel |
| `simulation` | Simulation | `casual` | Casual |
| `management` | Management | `educational` | Educational |
| `sandbox` | Sandbox | `mmo` | MMO |
| `open-world` | Open world | | |

The list lives in [`src/shared/genres.ts`](../src/shared/genres.ts); a new standard genre needs a translation in every UI language.

## Friends

Friends exchange only **links** (catalogs and games), never game files or saves: see [friends.md](friends.md). The launcher's key, the friend list and the libraries friends shared live in `peers/`.
