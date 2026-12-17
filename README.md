# LaunchPlay

[![Install LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install-large.svg)](https://github.com/criticmind/launchplay/releases/latest)

A game launcher and home game library. Connect a catalog by URL or as a local file; each game is described inline, by a manifest, or by a game folder on GitHub or your own file server, and the launcher keeps posters, metadata and save-file backups on your disk.

![Home](docs/screenshots/home-dark.jpg)

**[Installation](#installation)** · **[Add your game](#add-your-game-to-launchplay)** · **[Usage](#usage)** · **[Development](#development)** · **[License](#license)**

## Installation

### Download a release

Installers are published on the [Releases](https://github.com/criticmind/launchplay/releases) page of this repository. Pick the file for your system:

| System | File | How to install |
| --- | --- | --- |
| macOS (Apple Silicon and Intel) | `LaunchPlay-X.Y.Z-macos-universal.dmg` | Open the `.dmg` and drag **LaunchPlay** into **Applications**. |
| Windows (x64 and arm64) | `LaunchPlay-X.Y.Z-windows-setup.exe` | Run the installer; it picks the right build and lets you choose the folder. |
| Linux (x86_64) | `LaunchPlay-X.Y.Z-linux-x86_64.AppImage` | `chmod +x LaunchPlay-*.AppImage`, then run it. A `.tar.gz` is there too, for unpacking by hand. |

Builds are not signed yet, so the first launch needs one extra step:

- **macOS:** right click the app in Applications → **Open** → **Open**. Run it from Applications, not straight from Downloads, or it cannot update itself. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine /Applications/LaunchPlay.app`.
- **Windows:** SmartScreen shows "Windows protected your PC": press **More info** → **Run anyway**.

`SHA256SUMS.txt` in every release lists the checksums of the files (`shasum -a 256 -c SHA256SUMS.txt` on macOS, `sha256sum -c` on Linux).

Once installed, LaunchPlay finds new releases by itself: the sidebar shows **New version X.Y.Z**, and **Update now** on that page downloads, checks and installs it, then restarts the app. The macOS `.dmg`/`.zip`, the Windows installer and the AppImage update this way; the Linux `.tar.gz` and a copy run from source get a **Download from GitHub** link instead. See [docs/updates.md](docs/updates.md).

### Build from source

Requires [Node.js](https://nodejs.org) 22.13 or newer (pinned in `.nvmrc`; with nvm: `nvm install && nvm use`), `git` and `make`.

```bash
git clone https://github.com/criticmind/launchplay.git
cd launchplay
make dev        # installs dependencies on the first run, then starts the app
make package    # or build an installer for this OS into dist/
```

## Add your game to LaunchPlay

Your game needs no changes: LaunchPlay reads a small description file (the **manifest**) placed next to it. Each step below links to the document with the details.

1. **Describe the game.** Write `meta.yaml` (or `.json`, `.toml`) with the title, poster, art and a build for each system. Start from the [quick start](docs/game-metadata.md#quick-start), or give an LLM the [ready-made prompt](docs/game-metadata.md#a-prompt-for-an-llm) to write it from your repository. All fields: [docs/game-metadata.md](docs/game-metadata.md#fields).
2. **Publish it.** Put the manifest and art in a folder of your GitHub repository or on any web server; builds can stay on GitHub Releases or a CDN. See [where the manifest lives](docs/game-metadata.md#where-the-manifest-lives).
3. **Check how it looks.** In LaunchPlay, **Add game → Link to a game or catalog…** and paste the folder link: the preview shows what players will see. See [adding by link](docs/catalogs.md#adding-by-link).
4. **Translate it.** Titles and Markdown descriptions in several languages: [languages](docs/game-metadata.md#languages), [descriptions in Markdown](docs/game-metadata.md#descriptions-in-markdown).
5. **Keep players' saves.** List save locations and LaunchPlay backs them up and restores them: [saves](docs/game-metadata.md#saves-saves).
6. **Run it on other systems.** Windows builds through Wine, console ROMs through RetroArch, installers and setup scripts, launch options: [docs/plugins.md](docs/plugins.md).
7. **Share it.** Add a **Play on LaunchPlay** badge to your README; it opens the game in the app. See [docs/badges.md](docs/badges.md) and the [badge builder](https://criticmind.ai/launchplay/).
8. **List it in a catalog.** Add one line to an existing catalog or publish your own, with optional security claims: [docs/catalogs.md](docs/catalogs.md#games).

Before publishing, go through the [checklist](docs/game-metadata.md#checklist).

## Usage

### Add games from a catalog

A catalog is a JSON, YAML or TOML file, online or on your disk, that lists games with their descriptions, art and download links.

1. Open **Catalogs**. To try it, press **Connect the demo catalog**. Otherwise, on the **Sources** tab paste a catalog link (`https://…`) or press **Choose file…** for a catalog on this computer.
2. The **Games** tab lists the games of all connected catalogs; chips filter by catalog. Open a game to see its description, screenshots, which build fits your system and what the catalog says about its safety.
3. Press **Install**. The game is downloaded into the library folder, checked and unpacked; progress shows on the game and in the sidebar.

Catalogs refresh in the background (hourly, or as the catalog asks; local files as soon as they change) and with **Refresh now**. When a catalog ships a new build of an installed game, the game shows **Update**. Removing a catalog keeps the games already in your library.

The demo catalog ([`catalog/demo`](catalog/demo)) has fictional games with generated art; each is a tiny script that writes a save file and shows a message. To publish your own game or catalog, see [Add your game to LaunchPlay](#add-your-game-to-launchplay); [`catalog/test/catalog.json`](catalog/test/catalog.json) is an example catalog with every feature.

### Open a game from a badge

A game or catalog can have a **Play on LaunchPlay** button in its README; it opens the game (or catalog) right in the app, in the same preview as **Add by link**, and nothing is installed until you press **Install**. Badges, a ready-to-paste code and the link format are in [docs/badges.md](docs/badges.md):

```markdown
[![Play on LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play.svg)](https://criticmind.ai/launchplay/open/?url=owner/repo)
[![Install LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install.svg)](https://github.com/criticmind/launchplay/releases/latest)
```

### Add games from disk

Drop a file or folder onto the window, or press **Add game** in the sidebar. It accepts an archive (`.zip`, `.7z`, `.tar.gz`, …), a single executable (`.exe`, `.AppImage`, …), a macOS `.app`, a folder with an unpacked game, or a console ROM (Super Nintendo, Sega Genesis / Mega Drive, Master System, Game Gear).

The dialog guesses the title and version from the file name and matches it against connected catalogs. Check the details, optionally pick a result of the game details lookup (below) for a description and art, and choose **Copy into the library** or **Keep where it is**. Installers (`.msi`, `.dmg`, `.pkg`) are opened for you to run; add the installed folder afterwards.

### Play

**Home** shows what you played recently. **Library** lists all your games, filtered by installed, favorites, not installed or hidden, and by genre, sorted by recent play, title, playtime or date added. A game page has **Play**, playtime, screenshots and videos, a **Saves** tab, and under **More** the game details lookup, hiding and removing.

LaunchPlay tracks each session's playtime. Windows games on macOS and Linux run through **Wine**, console ROMs through **RetroArch**; both are found automatically when installed and set up in **Settings → Plugins**. When nothing on this computer can run a game, its page says what is missing. Emulators such as DuckStation or DOSBox can be added as external plugins ([`plugins/`](plugins), [docs/plugins.md](docs/plugins.md)).

### Game updates

When a game's catalog or manifest offers a new version, the game shows **Update to X** next to **Play**, and **Library** gets an **Updates** filter with **Update all**. Catalogs are checked in the background; **Check for updates** in Library, in Settings → Game updates or in a game's **More** menu checks right away. A game can name its own update command in the manifest; otherwise the new version is downloaded and replaces the old one, keeping saves, and the old version comes back if the update fails. Updates can also install automatically ([docs/plugins.md → Updates](docs/plugins.md#updates)).

### Save backups

For games whose manifest lists save locations, LaunchPlay backs up save files after each play session and before uninstalling, and offers to restore them when the game is installed again, even on another computer. The **Saves** tab of a game lists backups and makes or restores one by hand; a restore first backs up the current files, so it can be undone. **Settings → Saves** sets how many backups to keep and when to make them.

### Game details lookup

Games added from disk start with little more than a name. **Settings → Plugins → Game details lookup** takes links to sources of game details (titles, descriptions, genres, posters, screenshots, videos), one per line. Then the import dialog searches them, and **More → Find game details…** on any game page fills in or refreshes its details. A working source for the demo games:

```
https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/metadata/{{slug}}.json
```

The source format is in [docs/metadata.md](docs/metadata.md).

### Friends

**Friends → Share library** makes a link (or a `.lpshare` file) with your catalogs and games to send to a friend: only links, never game files or saves, signed with a key that stays on your computer. Your friend opens it with **Open a friend's library** (or pastes it into **Add by link**, or drops the file onto the window) and adds what they like; the games download from their own sources. **Copy invite link** and **Add friend** make a friend list, which keeps the last library each friend shared. Friends who have added each other connect directly, without servers (HyperDHT over the internet, mDNS on the local network), and see who is online; someone who added you shows up as a friend request. Connected friends get each other's library and its updates, and, if you turn it on in Settings → Friends, what you are playing. Details: [docs/friends.md](docs/friends.md).

### Settings and where data lives

**Settings** has the theme, language, library folder (where games are installed, can be another drive), downloads (speed limit, parallel downloads), saves, plugins and updates.

Everything else is plain files in the data folder, so it can be backed up or synced:

- macOS: `~/Library/Application Support/LaunchPlay`
- Windows: `%APPDATA%\LaunchPlay`
- Linux: `~/.config/LaunchPlay`

Set `LAUNCHPLAY_DATA=/some/folder` to use another one. The layout is in [docs/storage.md](docs/storage.md).

## Development

### Stack

- Electron (main process: windows, IPC, disk, downloads, processes)
- React 19 + Vite via `electron-vite`, TypeScript
- Theme follows the OS (`prefers-color-scheme` + `nativeTheme`); on macOS the sidebar uses vibrancy and the system accent color
- UI in English, Russian, Spanish, German, Italian, French, Japanese, Korean, Simplified Chinese and Vietnamese (`src/renderer/src/i18n`). By default it follows the system language (English when the system language is not one of these); Settings → Language picks a fixed one

### Running

Requires Node.js 22.13 or newer (the catalog index uses the built-in `node:sqlite`) (pinned in `.nvmrc`). With nvm: `nvm install && nvm use`. Every `make` target checks the Node version first.

The `Makefile` wraps the npm scripts; run `make` (or `make help`) to list all targets.

```bash
make install     # npm ci (re-runs only when package.json or the lockfile changes)
make dev         # Electron with hot reload (alias: make run)
make dev-mock    # Electron on the in-memory mock backend (no disk access)
make web         # UI only, in a browser at http://localhost:5199 (mock backend)
make build       # build into out/
make preview     # run the production build in Electron
make test        # Vitest suite (make test-watch for watch mode)
make lint        # oxlint + type-check
make check       # lint + test + build, what CI runs
make icons       # regenerate app icons for all OSes (scripts/icons.mjs)
make package     # installers for this OS into dist/ (make package-dir: unpacked app only)
make clean       # remove out/ and dist/ (make distclean also removes node_modules)
```

Every target installs dependencies first if needed. The same commands via npm directly:

```bash
npm install
npm run dev      # Electron with hot reload
npm run web      # UI only, in a browser at http://localhost:5199 (same mock backend)
npm run build    # build into out/
npm run typecheck
npm test
npm run lint
npm run package  # electron-builder for the current OS
```

### Translations

UI strings go through `t()` from `src/renderer/src/i18n`. The key is the English text itself (`t('Install «{title}»', { title })`), so English needs no dictionary (`en.ts` holds only plurals); `ru.ts`, `de.ts`, `ja.ts` and the other files map each key to that language. Plurals are tables keyed by `Intl.PluralRules` categories (`one`, `few`, `many`, `other`) with the number in `{count}`. A `#context` suffix separates keys that are the same in English but not in another language (`'Installed#status'`). A test fails when a key used in the code is missing from any language, when a translated string is no longer used, or when placeholders differ. Error messages from the main process are English.

To add a language: add its code and name to `src/shared/languages.ts`, add `xx.ts` next to `ru.ts` and register it in `DICTS` in `i18n/index.ts`, and translate the native file dialog strings in `DIALOG_TEXT` in `src/main/index.ts`. The Settings picker lists `UI_LANGUAGES` by itself.

### Tests, lint and packaging

- Tests use [Vitest](https://vitest.dev) and live next to the code in `__tests__` folders (`src/**/*.test.ts`). The disk backend is tested end to end against temp folders, with a fetcher that serves `file:` URLs.
- Lint uses [oxlint](https://oxc.rs) (`.oxlintrc.json`): typescript-eslint does not support TypeScript 7 yet.
- Packaging uses [electron-builder](https://www.electron.build) (`electron-builder.yml`). App icons for every OS (`build/icon.icns`, `build/icon.ico`, `build/icons/*.png`, plus the runtime window icon in `src/main/assets/`) are generated from one vector design in `scripts/icons.mjs`: edit it and run `make icons`. macOS builds are unsigned until a Developer ID is configured (`CSC_LINK`, `CSC_KEY_PASSWORD`); unsigned apps need right-click → Open the first time.
- CI (`.github/workflows/ci.yml`) runs `make check` on every push to `main` and on every pull request.
- Releases (`.github/workflows/release.yml`): push a version tag, e.g. `git tag v0.2.0 && git push origin v0.2.0`. The workflow runs `make check`, builds installers on macOS (universal `.dmg` + `.zip`), Windows (x64 + arm64 NSIS `.exe`) and Linux (`.AppImage` + `.tar.gz`), and publishes them with `SHA256SUMS.txt` as a GitHub Release named after the tag. The app version is taken from the tag, so `package.json` need not be bumped first. The release notes come from `docs/releases/vX.Y.Z.md` when that file exists (commit it before tagging); otherwise GitHub lists the merged pull requests. Tags with a suffix (`v0.2.0-beta.1`) become pre-releases. Starting the workflow by hand from the Actions tab builds the installers as run artifacts without publishing anything. Builds are unsigned for now: macOS asks to confirm the first launch (right click > Open), Windows SmartScreen shows "More info > Run anyway". Installed copies find new releases and update themselves in one click ([docs/updates.md](docs/updates.md)).

### Layout

```
src/
  main/        Electron main process: window, IPC handler for the API
    backend/   disk backend: storage, settings, catalogs, media cache (lp-media: protocol),
               installer, launcher, import from disk
    plugins/   plugin registry, built-in native, Wine and RetroArch plugins, plugin.json (external) plugins
  preload/     window.launchplay bridge (contextBridge)
  shared/
    types.ts   data model: Catalog, GameManifest, GameState, SaveBackup, AppSettings, friends' shares
    api.ts     LaunchPlayApi interface between the UI and main
    plugins.ts plugin descriptors and choosing the build + plugin for a game
    settings-schema.ts  unified options format (fields, groups, tabs, nested pages) and config storage
    mock/      fixtures, procedural poster art, in-memory backend
  renderer/    React UI: home, library, game page, catalogs, friends, settings
docs/
  storage.md   on-disk storage layout
  plugins.md   plugins: manifest fields, plugin interface, plugin.json, options format
  metadata.md  game details lookup: source links, the launchplay.metadata/v1 response format
  updates.md   app updates from GitHub Releases: checks, install per OS, release rules
  releases/    release notes, one vX.Y.Z.md per version (used by the release workflow)
  friends.md   friends: identity keys, the library share format (launchplay.share/v1)
  badges.md    README badges and launchplay:// links that open a game or catalog in the app
  badges/      the badge images (npm run badges)
site/          GitHub Pages: badge builder and the page that hands badge links to the app
  examples/    sample catalog and game manifest
plugins/       example external plugins (RetroArch for Sega Genesis, DuckStation for PlayStation)
catalog/
  demo/        demo catalog served from GitHub: catalog.json, games/<slug>/manifest.json + art
  test/        local test catalog: every kind of game entry, source info, security claims
  metadata/    static game details source for the demo games (<slug>.json)
```

Storage is described in [docs/storage.md](docs/storage.md); the catalog format, game folders, security claims and the local catalog index in [docs/catalogs.md](docs/catalogs.md); plugins (Wine, emulators) and their options format in [docs/plugins.md](docs/plugins.md); the game details lookup and its source format in [docs/metadata.md](docs/metadata.md).

## License

Free to use, copy, modify and distribute, including commercially, under the [LaunchPlay License](LICENSE) (MIT with attribution). Any copy or derived program must credit the original author: show "Based on LaunchPlay by Criticmind, Inc. (https://criticmind.ai)" in its About screen, or in the README if it has no user interface.

Author: [Criticmind, Inc.](https://criticmind.ai)
