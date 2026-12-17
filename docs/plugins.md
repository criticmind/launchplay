# Plugins: installing and running games for other platforms

LaunchPlay installs and runs every game through a **plugin** (a "driver"). A game manifest says, for each build, which system the build is made for and how it is installed. The launcher picks a build and a plugin that can handle it on this machine:

- a build for the launcher's own OS goes to the built-in **native** plugin;
- a Windows build on macOS or Linux goes to the built-in **Wine** plugin, if Wine is installed;
- a Super Nintendo, Sega Genesis / Mega Drive, Master System or Game Gear ROM goes to the built-in **RetroArch** plugin, if RetroArch is installed;
- a PlayStation disc image or a DOS game goes to an emulator plugin, if one is installed.

When nothing can run a game, the game page says which platform it needs and why the plugins that could run it are not usable (disabled, or their program is not installed).

Plugins can also **find game details** (titles, descriptions, art, genres) instead of, or as well as, running games: the built-in *Game details lookup* plugin does that. See [metadata.md](metadata.md).

Types: [`src/shared/plugins.ts`](../src/shared/plugins.ts) (descriptors, run plans), [`src/shared/settings-schema.ts`](../src/shared/settings-schema.ts) (options), [`src/main/plugins/types.ts`](../src/main/plugins/types.ts) (the interface plugins implement).

## In the game manifest

Each entry of `builds` has:

| Field | Meaning |
| --- | --- |
| `platform` | The system the build is made for: `macos`, `windows`, `linux`, or any other lowercase id such as `dos`, `nes`, `snes`, `gba`, `sega-genesis`, `sega-saturn`, `ps1`, `ps2`, `psp` (well-known ids have display names in `PLATFORM_NAMES`). |
| `install` | How to install it: `archive` (unpack a `.zip` or `.tar.*`), `file` (keep the single downloaded file: an executable, a ROM, a disc image). Optional: guessed from the URL, archives by extension, anything else as `file`. |
| `runner` | Optional id of the preferred plugin, when several could run the build. |
| `executable` | What to start, relative to the install folder. For emulators, the ROM or disc image (`game.cue`). |

```json
"builds": [
  { "platform": "windows", "install": "archive", "version": "1.2", "url": "game-win64.zip", "executable": "Game.exe" },
  { "platform": "sega-genesis", "install": "file", "version": "1.0", "url": "game.md", "executable": "game.md" }
]
```

### How a build and a plugin are chosen

`resolveRun` in `src/shared/plugins.ts`:

1. Builds are ordered: builds for the host OS first (exact `arch`, then `universal`, then any), then the other platforms in manifest order.
2. For each build, the plugins that fit are those whose `platforms` include the build's platform (or `host`, for a build of the host OS), whose `hosts` include this OS, and whose `installMethods` include the build's install method. The build's `runner` goes first.
3. The first fitting plugin that is **enabled** and **ready** (its `check()` passed) wins.
4. Otherwise the result lists the platforms of the game and the plugins that would fit but are disabled or unavailable.

The library sends this result with every game (`LibraryGame.run`), so the UI can show "Runs through Wine" or "Needs a plugin for PlayStation". The installed state records the plugin and platform (`install.runner`, `install.platform`), so a game always launches, and updates, the way it was installed.

## Launch scenarios

A build can say how it starts on each kind of host, in `launch`. The files are the build's; a scenario only changes how they are started. The most specific key for the machine wins: `macos-arm64` (or `macos-x64`, `linux-arm64`, …), then `macos` / `windows` / `linux`, then `*`. Without a matching scenario the build's own fields apply, as before.

```json
{
  "platform": "windows",
  "install": "archive",
  "url": "game-win64.zip",
  "executable": "app.exe",
  "args": ["--super"],
  "launch": {
    "macos": {
      "requires": [["wine", "whisky"]],
      "runner": "direct",
      "executable": "wine/run.sh",
      "args": "--option=100",
      "env": { "GAME_MODE": "fast" },
      "cwd": ".",
      "plugins": { "wine": { "config": { "desktop.enabled": true, "desktop.size": "1280x720" } } }
    },
    "linux": { "runner": "wine" }
  }
}
```

| Field | Meaning |
| --- | --- |
| `requires` | Plugins that must be installed, enabled and ready, by id or **alias**. Every entry is required; an entry that is a list means one of them, in order of preference (`[["wine", "whisky"]]`). |
| `runner` | Who starts the game. `"direct"`: LaunchPlay starts `executable` itself (a script or binary shipped with the game). A plugin id or alias (`"wine"`): that plugin starts it. Absent: chosen by the build's platform, like a build without a scenario. |
| `executable` | Relative to the install folder. Default: the build's. |
| `args` | A list, or a string split like a shell does (`"--a \"two words\""`). A scenario with its own `executable` does not inherit the build's `args`. `{installDir}`, `{home}`, `{appData}`, `{documents}` are substituted. |
| `env` | Extra environment variables (values substituted like `args`). |
| `cwd` | Working folder relative to the install folder. Default: the executable's folder. |
| `plugins` | Per-game option values by plugin id or alias. Only options the plugin marks `perGame` apply (Wine: virtual desktop, DXVK, esync/fsync, log level); paths, commands and environment options are ignored, so a catalog cannot make a plugin run something else. They apply to this game's launches only and never change the user's settings. |

**Direct scripts and required plugins.** With `"runner": "direct"` the script runs as is: `.sh`/`.command` are made executable, `.bat`/`.cmd` go through `cmd.exe`, `.ps1` through PowerShell. Each required plugin adds its environment so the script can call it:

- Wine: `LP_WINE` (the Wine binary), `WINEPREFIX` (the game's prefix), `WINEDEBUG`, `WINEESYNC`/`WINEFSYNC`, `WINEDLLOVERRIDES` per its options, and `LP_WINE_DESKTOP` (`1280x720`) when the virtual desktop is on.
- An external plugin: `LP_<ID>` and `LP_<ALIAS>` (upper case, other characters as `_`) with the path of the program it found, e.g. `LP_WHISKY`.

A run script can then be as simple as `"$LP_WINE" ../app.exe "$@"`.

**Choosing.** Builds are tried in the usual order; for each, its scenario for this host must be met: all `requires` found, and the runner usable. The first build that works is installed. If none works, the game page says what is missing ("Needs Wine or Whisky") or which plugin is turned off or not set up. At launch the scenario is resolved again for the installed build, so a manifest update or a newly installed plugin takes effect without reinstalling.

**Aliases.** A plugin lists the names it answers to in `aliases` (built-in Wine: `wine`). A Whisky or CrossOver plugin would declare `"aliases": ["whisky", "wine"]`, so manifests that ask for `wine` accept it.

## Setup after install

Some games need something to run once after their files are downloaded: an installer (`setup.exe /S`), a script that unpacks data or registers runtimes, `winetricks`. A build lists it in `setup`, by host, with the same keys and fields as `launch`:

```yaml
builds:
  - platform: windows
    url: setup-files.zip
    executable: Game/game.exe
    setup:
      windows: { executable: setup.exe, args: "/S /D={installDir}\\Game" }
      linux:   { runner: wine, executable: setup.exe, args: "/S" }
      macos:   { requires: [wine], runner: direct, executable: scripts/install-mac.sh, args: ["{installDir}"] }
```

- The setup runs from the install folder once the build is downloaded and unpacked, before the game counts as installed (the game shows **Running setup…**). It is resolved like a launch scenario: `requires`, `runner` (`direct`, a plugin, or chosen by the build's platform), `env`, `cwd` and `plugins` all work.
- It must exit with code 0. Otherwise the install fails with "Setup … exited with code N" and the game stays not installed. A setup script is made executable first on macOS and Linux.
- An installer should put the game inside `{installDir}` (as above), so `executable` can find it and uninstall removes it.
- A build with no `setup` entry for this host just installs as before. Updates run the setup again.
- The game preview in a catalog says "runs its setup after downloading" when the chosen build has one.

## Updates

A game has an update when its refreshed manifest offers another `version` of the build it was installed from (same platform). LaunchPlay notices that:

- in the background, whenever a catalog is refreshed (every hour by default, or the catalog's `refresh`), and every hour for games added by a link or whose catalog was removed;
- when you press **Check for updates** in Library or in Settings → Game updates (all installed games), or in the game's **⋯** menu (that game). This re-reads the game's catalog first, then its manifest.

The game then shows **Update to X** next to **Play**, its version reads `1.0 → 2.0`, and Library gets an **Updates** filter with **Update all**. With Settings → Game updates → *Install game updates automatically*, an update starts as soon as it is found; a running game is updated after it is closed.

An update keeps the platform and the plugin the game was installed with, and runs one of two ways:

**An update command.** A build can say how to update an installed copy, by host, with the same keys and fields as `launch` and `setup`:

```yaml
builds:
  - platform: windows
    version: "2.0"
    url: game-2.0.zip
    executable: Game.exe
    update:
      windows: { executable: updater.exe, args: "--from {previousVersion} --to {version} --silent" }
      "*":     { runner: direct, executable: tools/patch.sh, args: ["{installDir}"] }
```

- The command runs in the **current** install folder (the old version's files), before anything is downloaded. It is the game's own updater or a patch script: it fetches what it needs itself.
- Besides `{installDir}`, `{home}`, `{appData}` and `{documents}`, its `args` and `env` get `{version}` (the new version) and `{previousVersion}` (the installed one). The process also gets `LP_UPDATE_FROM`, `LP_UPDATE_TO`, `LP_BUILD_URL` and, when the manifest has it, `LP_BUILD_SHA256`.
- It must exit with code 0; then the game counts as the new version. Otherwise the update fails, the game stays on the old version and still shows the update.
- The game shows **Updating…** while it runs. `setup` does not run after an update command.

**A new download.** Without an `update` entry for this host (or when installing the same version again), the new build is downloaded and replaces the old one:

1. The old folder is moved aside to `<libraryPath>/<id>.previous`.
2. The build is downloaded and unpacked into `<libraryPath>/<id>/` as for a first install, and its `setup` runs.
3. Saves kept inside the game folder (`saves` paths with `{installDir}`) are copied from the old folder into the new one. Other files of the old version are not kept.
4. The old folder is deleted. If any step fails, the new files are removed and the old folder is put back.

Either way, when the manifest lists `saves`, a save backup is made first (reason *Before update*), so a new version that breaks saves can be undone from the Saves tab. If LaunchPlay quits during an update, the old version is put back on the next start (`games/<id>/install.previous.json` keeps the state until the update ends).

## The plugin interface

```ts
interface LauncherPlugin {
  descriptor: PluginDescriptor   // id, name, version, provides, platforms, hosts, installMethods, settings
  check(ctx): Promise<PluginStatus>   // ready | unavailable (with a message) | unsupported-host | error
  // runner plugins
  install?(job, ctx): Promise<void>    // put the build's files into job.installDir
  launch?(job, ctx): Promise<RunningGame>
  environment?(job, ctx): Promise<Record<string, string>> // for games whose scenario requires it
  uninstall?(job, ctx): Promise<void> // clean up outside the install folder
  // metadata plugins (docs/metadata.md)
  searchMetadata?(query, ctx): Promise<MetadataSearchResult>
  lookupMetadata?(link, ctx): Promise<MetadataCandidate | null>
}
```

`descriptor.provides` says what the plugin does: `["runner"]` (the default), `["metadata"]`, or both. Only runner plugins are considered by `resolveRun`; a metadata-only plugin has empty `platforms` and `installMethods`.

The backend owns the library state, the install queue, progress events, playtime and save backups; a plugin only installs and starts. `check()` runs on startup, after the plugin's settings change, and before every install (so installing Wine while the launcher runs is noticed).

Every call gets a `PluginContext`:

- `settings`: the **global settings object**: app settings plus `settings.plugins[<id>] = { enabled, config }` for every plugin, defaults filled in. Read-only; it is a fresh snapshot each time it is read.
- `config`: this plugin's options; `configOf(id)`: another plugin's.
- `host`: OS, arch, and the `{home}`, `{appData}`, `{documents}` folders.
- `dataDir`: `<data>/plugin-data/<id>/`, the plugin's own folder (Wine keeps its prefixes there).
- `fetch`: the app's fetch (system proxy, `file:` URLs).

The renderer sees the same object through `getSettings()` and the `settings-changed` event.

## Built-in plugins

| Id | Runs | Options |
| --- | --- | --- |
| `launchplay.native` | builds for the host OS | flat: verify checksums, launch through a command (`gamemoderun`, `mangohud`), environment variables. Cannot be disabled. |
| `launchplay.wine` | `windows` builds on macOS and Linux | tabs: **General** (Wine executable; a *Prefix* group: one prefix per game or shared, prefix folder, delete on uninstall), **Graphics** (*Direct3D* group: prefer DXVK; a nested **Virtual desktop** page: on/off and size), **Advanced** (esync, fsync, Wine log level, environment variables). |
| `launchplay.retroarch` | `snes`, `sega-genesis`, `sega-master-system`, `sega-game-gear` ROMs (file or archive) through [RetroArch](https://www.retroarch.com) | tabs: **General** (RetroArch executable, cores folder, fullscreen, extra arguments), **Cores** (the core per system: automatic, a known core, or a core file), **Gamepad** (a page per layout: SNES, Genesis, Master System / Game Gear; which console button each gamepad button presses). Alias `retroarch`. |
| `launchplay.metadata` | nothing: finds game details ([metadata.md](metadata.md)) | flat groups: **Sources** (source links, one per line, with `{{query}}` / `{{game_name}}`), **Search** (search when adding from disk, results per source, timeout). *Needs setup* until a source is added. |

### RetroArch: retro consoles

RetroArch was chosen over one standalone emulator per console: one program covers every system here (and many more later), it runs on macOS, Linux and Windows, it sets up known gamepads by itself (its autoconfig database), and it is free. Each system runs on a libretro **core**; RetroArch and its cores are not bundled.

- **RetroArch** is looked up in the configured path, then `retroarch` in `PATH`, then the usual places: `/Applications/RetroArch.app` (and `~/Applications`, Steam) on macOS; `/usr/games/retroarch`, Steam and the Flathub app (`flatpak run org.libretro.RetroArch`) on Linux; `C:\RetroArch-Win64`, `%APPDATA%\RetroArch`, Steam on Windows.
- **Cores** are looked up in the configured cores folder, else in `libretro_directory` of RetroArch's own `retroarch.cfg`, else the default cores folders of each OS (and `/usr/lib/libretro` and similar on Linux). With *Automatic* the first installed core of the list wins: SNES `snes9x`, `bsnes`, `snes9x2010`, `mesen-s`, `bsnes_hd_beta`; Genesis `genesis_plus_gx`, `picodrive`, `blastem`, `genesis_plus_gx_wide`; Master System `genesis_plus_gx`, `picodrive`, `gearsystem`, `smsplus`; Game Gear `genesis_plus_gx`, `gearsystem`, `smsplus`.
- The plugin is *Needs setup* until RetroArch and at least one core are found; a game whose core is missing says which core to install (RetroArch → Online Updater → Core Downloader).
- Launch: `retroarch -L <core> [--fullscreen] [--appendconfig <cfg>] <extra arguments> <game args> <rom>`.
- **Gamepad.** RetroArch maps each physical controller to its RetroPad by itself. The *Gamepad* tab changes which console button each RetroPad button presses (e.g. the bottom button → Genesis **A**), per layout. When anything differs from *Default*, the launch writes a remap file `<data>/plugin-data/launchplay.retroarch/remaps/<gameId>/<Core name>/<Core name>.rmp` and a config appended with `--appendconfig` that points `input_remapping_directory` there. That config also sets `config_save_on_exit` and `remap_save_on_exit` to false, so the launcher's remap folder never ends up in the user's `retroarch.cfg` (side effect: RetroArch does not save its own settings when such a game quits). With every button on *Default* nothing is written and the user's own RetroArch remaps apply. The gamepad options are `perGame`, so a manifest can set a layout for one game.
- Binding physical buttons by index (press-to-bind) is not offered: indices differ per controller and OS, and RetroArch's autoconfig already handles that.

Wine is looked up in the configured path, then `wine64`/`wine` in `PATH`, then the usual macOS locations (Wine Stable/Staging apps, Homebrew). Each game gets its own prefix in `<data>/plugin-data/launchplay.wine/prefixes/<gameId>` unless prefixes are shared; Wine creates it on first launch. Prefixes are kept when a game is uninstalled unless that option is on, since games often keep saves inside the prefix.

## External plugins (`plugin.json`)

An external plugin is a folder with a `plugin.json`, installed with **Settings → Plugins → Install plugin** (or `installPlugin(path)`). It is copied to `<data>/plugins/<id>/`; installing a plugin with the same id again replaces it (an update) and keeps its settings. External plugins contain no code: they install builds the built-in way and start a program with a command template, which covers emulators, DOSBox, ScummVM and similar. Examples: [`plugins/`](../plugins).

```json
{
  "schema": "launchplay.plugin/v1",
  "id": "community.retroarch-genesis",
  "name": "Sega Genesis (RetroArch)",
  "version": "1.0.0",
  "platforms": ["sega-genesis", "sega-master-system"],
  "hosts": ["macos", "linux", "windows"],
  "install": ["file", "archive"],
  "run": {
    "command": ["{config.retroarch}", "retroarch", "/Applications/RetroArch.app/Contents/MacOS/RetroArch"],
    "args": [
      { "if": "core", "args": ["-L", "{config.core}"] },
      { "if": "fullscreen", "args": ["--fullscreen"] },
      "{game}"
    ],
    "env": { "SDL_GAMECONTROLLERCONFIG_FILE": "{pluginDir}/gamecontrollerdb.txt" }
  },
  "settings": { "version": 1, "children": [ … ] }
}
```

- `id`: lowercase letters, digits, `.`, `_`, `-`. `launchplay.*` is reserved.
- `aliases`: optional names manifests can use for this plugin in `requires` and `runner`, e.g. `["whisky", "wine"]`.
- `hosts`: optional, default all. `install`: `archive` and/or `file`, default both.
- `run.command`: candidates; the first one that resolves (an existing absolute path, or a name found in `PATH`) is used. Empty results are skipped, so `{config.binary}` can come first and fall back to defaults when the setting is empty. When none resolves, the plugin is shown as unavailable with the name it looked for.
- `run.args`: strings, or `{ "if": "<setting>", "equals"?: value, "args": [...] }` added only when the setting is set (true, a non-empty string or list) or equals the value. An argument that is exactly `{config.<list setting>}` becomes one argument per line; an argument that expands to an empty string is dropped. The manifest's `args` are appended.
- Template variables: `{game}` (absolute path of the build's `executable`), `{installDir}`, `{gameId}`, `{pluginDir}`, `{pluginData}`, `{home}`, `{appData}`, `{documents}`, `{config.<dotted key>}`.
- A broken `plugin.json` does not stop the launcher: the plugin is listed with its error.

## Options: one format for every plugin

Options are described by a **settings schema**: a tree of layout nodes and fields (`src/shared/settings-schema.ts`). The same format serves a flat list of options and a deep hierarchy:

| Node | What it is |
| --- | --- |
| `boolean`, `string`, `number`, `select`, `path`, `list` | Fields. Each has a `key`, `title`, optional `description` and `default`. `number` has `min`/`max`/`step`/`unit`; `select` has `options` and `display: dropdown \| segmented`; `path` has `pick: file \| folder`; `string` can be `multiline` or `secret`; `list` is one string per line. |
| `group` | A titled section of fields on the same page. |
| `tabs` | Tabs, each with its own nodes. |
| `page` | A row that opens a nested settings page (with a back button and breadcrumbs). `summaryKey` shows a field's value on the row. Pages nest. |

A field with `"perGame": true` may be set per game by a manifest's launch scenario (`plugins.<id>.config`); leave it off for paths, commands and anything a catalog should not control.

Any node can have `when: { "key": "<field>", "equals": value | [values] }` to show it only for some values of another field (fields, groups and pages).

**Layout never decides storage.** A field's value is stored under its `key` only; a dotted key is stored nested (`"desktop.size"` → `{ "desktop": { "size": "1920x1080" } }`). Moving a field to another tab or page keeps its value.

**Storage.** `settings.json` keeps, per plugin, only what the user changed:

```json
"plugins": {
  "launchplay.wine": { "enabled": true, "config": { "desktop": { "enabled": true, "size": "1280x720" } } },
  "community.retroarch-genesis": { "config": { "core": "/Users/me/Library/Application Support/RetroArch/cores/genesis_plus_gx_libretro.dylib" } }
}
```

When read, stored values are checked against the schema and missing ones get their defaults (`resolveConfig`); keys the schema no longer has are dropped from what plugins see. Changes go through `updatePluginConfig(id, { "<dotted key>": value })`: unknown keys and values of the wrong type are rejected, `null` resets a field to its default. `setPluginEnabled(id, enabled)` turns a plugin on or off. Both emit `plugins-changed` and `settings-changed`, and run plans of library games are recomputed.

## API

`listPlugins()`, `setPluginEnabled(id, enabled)`, `updatePluginConfig(id, patch)`, `installPlugin(path)`, `removePlugin(id)`, `refreshPlugins()`, `pickFile(title, extensions?)` for path options; event `plugins-changed`. See [`src/shared/api.ts`](../src/shared/api.ts).

## Not yet

- Plugins with code (a JavaScript entry point) and plugins from catalogs.
- Per-game option overrides set by the user in the UI (manifests can already set `perGame` options).
- Launch options: several ways to start one game (editor, safe mode, server) behind the Play button.
- Ready-made setup recipes (vcredist, .NET, `winetricks` into the prefix) instead of a script per game.
- Save backups inside a Wine prefix: `{appData}` in a Windows save path still means the host folder.
- The `installer` method as an install format of its own (today an installer runs as a `setup` step).
