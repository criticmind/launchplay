# LaunchPlay

A game launcher and home game library. Connect a JSON catalog by URL; each game is described by a manifest hosted on GitHub or your own file server, and the launcher keeps posters, metadata and save-file backups on your disk.

> Status: catalogs, the library, installing, launching (with playtime) and adding games from disk work on real files. Save-file backups are next.

## Try it

Open **Catalogs** and press **Connect demo catalog**, or paste a catalog URL. The demo catalog lives in [`catalog/demo`](catalog/demo): fictional games with generated art, a working example of the [catalog and manifest formats](docs/storage.md#catalog-and-manifest). Its games install and run: each is a tiny script that writes a save file and shows a message.

![Home](docs/screenshots/home-dark.jpg)

## Stack

- Electron (main process: windows, IPC; later disk, downloads, processes)
- React 19 + Vite via `electron-vite`, TypeScript
- Theme follows the OS (`prefers-color-scheme` + `nativeTheme`); on macOS the sidebar uses vibrancy and the system accent color

## Running

Requires Node.js 22.12 or newer (pinned in `.nvmrc`). With nvm: `nvm install && nvm use`. Every `make` target checks the Node version first.

The `Makefile` wraps the npm scripts; run `make` (or `make help`) to list all targets.

```bash
make install     # npm ci (re-runs only when package.json or the lockfile changes)
make dev         # Electron with hot reload (alias: make run)
make dev-mock    # Electron on the in-memory mock backend (no disk access)
make web         # UI only, in a browser at http://localhost:5199 (mock backend)
make build       # build into out/
make preview     # run the production build in Electron
make test        # tests (when added) + type-check; make lint / make typecheck also available
make check       # test + build, what CI should run
make clean       # remove out/ and dist/ (make distclean also removes node_modules)
```

Every target installs dependencies first if needed. The same commands via npm directly:

```bash
npm install
npm run dev      # Electron with hot reload
npm run web      # UI only, in a browser at http://localhost:5199 (same mock backend)
npm run build    # build into out/
npm run typecheck
```

## Layout

```
src/
  main/        Electron main process: window, IPC handler for the API
    backend/   disk backend: storage, settings, catalogs, media cache (lp-media: protocol),
               installer, launcher, import from disk
  preload/     window.launchplay bridge (contextBridge)
  shared/
    types.ts   data model: Catalog, GameManifest, GameState, SaveBackup, AppSettings, P2P types
    api.ts     LaunchPlayApi interface between the UI and main
    mock/      fixtures, procedural poster art, in-memory backend
  renderer/    React UI: home, library, game page, catalogs, friends (preview), settings
docs/
  storage.md   on-disk storage layout
  examples/    sample catalog and game manifest
catalog/
  demo/        demo catalog served from GitHub: catalog.json, games/<slug>/manifest.json + art
```

Storage and the catalog/manifest formats are described in [docs/storage.md](docs/storage.md).
