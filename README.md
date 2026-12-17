# LaunchPlay

A game launcher and home game library. Connect a catalog by URL or as a local file; each game is described inline, by a manifest, or by a game folder on GitHub or your own file server, and the launcher keeps posters, metadata and save-file backups on your disk.

> Status: catalogs, the library, installing, launching (with playtime), adding games from disk and save-file backups work on real files.

## Try it

Open **Catalogs** and press **Connect demo catalog**, or paste a catalog URL. The demo catalog lives in [`catalog/demo`](catalog/demo): fictional games with generated art, a working example of the [catalog and manifest formats](docs/storage.md#catalog-and-manifest). Its games install and run: each is a tiny script that writes a save file and shows a message.

![Home](docs/screenshots/home-dark.jpg)

## Stack

- Electron (main process: windows, IPC; later disk, downloads, processes)
- React 19 + Vite via `electron-vite`, TypeScript
- Theme follows the OS (`prefers-color-scheme` + `nativeTheme`); on macOS the sidebar uses vibrancy and the system accent color
- UI in English, Russian, Spanish, German, Italian, French, Japanese, Korean, Simplified Chinese and Vietnamese (`src/renderer/src/i18n`). By default it follows the system language (English when the system language is not one of these); Settings → Language picks a fixed one

## Running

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

## Translations

UI strings go through `t()` from `src/renderer/src/i18n`. The key is the English text itself (`t('Install «{title}»', { title })`), so English needs no dictionary (`en.ts` holds only plurals); `ru.ts`, `de.ts`, `ja.ts` and the other files map each key to that language. Plurals are tables keyed by `Intl.PluralRules` categories (`one`, `few`, `many`, `other`) with the number in `{count}`. A `#context` suffix separates keys that are the same in English but not in another language (`'Installed#status'`). A test fails when a key used in the code is missing from any language, when a translated string is no longer used, or when placeholders differ. Error messages from the main process are English.

To add a language: add its code and name to `src/shared/languages.ts`, add `xx.ts` next to `ru.ts` and register it in `DICTS` in `i18n/index.ts`, and translate the native file dialog strings in `DIALOG_TEXT` in `src/main/index.ts`. The Settings picker lists `UI_LANGUAGES` by itself.

## Tests, lint and packaging

- Tests use [Vitest](https://vitest.dev) and live next to the code in `__tests__` folders (`src/**/*.test.ts`). The disk backend is tested end to end against temp folders, with a fetcher that serves `file:` URLs.
- Lint uses [oxlint](https://oxc.rs) (`.oxlintrc.json`): typescript-eslint does not support TypeScript 7 yet.
- Packaging uses [electron-builder](https://www.electron.build) (`electron-builder.yml`, icon in `build/icon.png`). macOS builds are unsigned until a Developer ID is configured (`CSC_LINK`, `CSC_KEY_PASSWORD`); unsigned apps need right-click → Open the first time.
- CI (`.github/workflows/ci.yml`) runs `make check` on every push to `main` and on every pull request.
- Releases (`.github/workflows/release.yml`): push a version tag, e.g. `git tag v0.2.0 && git push origin v0.2.0`. The workflow runs `make check`, builds installers on macOS (universal `.dmg` + `.zip`), Windows (x64 + arm64 NSIS `.exe`) and Linux (`.AppImage` + `.tar.gz`), and publishes them with `SHA256SUMS.txt` as a GitHub Release named after the tag. The app version is taken from the tag, so `package.json` need not be bumped first. Tags with a suffix (`v0.2.0-beta.1`) become pre-releases. Starting the workflow by hand from the Actions tab builds the installers as run artifacts without publishing anything. Builds are unsigned for now: macOS asks to confirm the first launch (right click > Open), Windows SmartScreen shows "More info > Run anyway". Installed copies find new releases and update themselves in one click ([docs/updates.md](docs/updates.md)).

## Layout

```
src/
  main/        Electron main process: window, IPC handler for the API
    backend/   disk backend: storage, settings, catalogs, media cache (lp-media: protocol),
               installer, launcher, import from disk
    plugins/   plugin registry, built-in native, Wine and RetroArch plugins, plugin.json (external) plugins
  preload/     window.launchplay bridge (contextBridge)
  shared/
    types.ts   data model: Catalog, GameManifest, GameState, SaveBackup, AppSettings, P2P types
    api.ts     LaunchPlayApi interface between the UI and main
    plugins.ts plugin descriptors and choosing the build + plugin for a game
    settings-schema.ts  unified options format (fields, groups, tabs, nested pages) and config storage
    mock/      fixtures, procedural poster art, in-memory backend
  renderer/    React UI: home, library, game page, catalogs, friends (preview), settings
docs/
  storage.md   on-disk storage layout
  plugins.md   plugins: manifest fields, plugin interface, plugin.json, options format
  metadata.md  game details lookup: source links, the launchplay.metadata/v1 response format
  updates.md   app updates from GitHub Releases: checks, install per OS, release rules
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
