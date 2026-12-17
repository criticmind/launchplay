# Game metadata: adding your game to LaunchPlay

This page is for game developers and catalog maintainers. It describes the **game manifest** (`launchplay.game/v1`): the one file that tells LaunchPlay what a game is called, how it looks in the library, where to download it, how to start it on each system and where it keeps its saves. Write it once, put it next to your game (in a GitHub repository, on a web server or a NAS), and any catalog can list your game by linking to it.

At the end there is a [ready-made prompt](#a-prompt-for-an-llm) you can give to an LLM (Claude, ChatGPT, …) so it writes the manifest for you from your repository or release page.

Related pages: [catalogs.md](catalogs.md) (catalogs that list games), [plugins.md](plugins.md) (builds for other platforms, launch scenarios, setup steps), [storage.md](storage.md) (what the launcher keeps on disk). Types: `GameManifest` in [`src/shared/types.ts`](../src/shared/types.ts); validation in [`src/main/backend/schema.ts`](../src/main/backend/schema.ts).

## Quick start

1. Create a folder for the game's metadata, for example `launchplay/` in your game's repository.
2. Put art next to it: a 2:3 poster, a 16:9 backdrop, a few screenshots.
3. Write `meta.yaml` (or `meta.json`, `meta.toml`):

   ```yaml
   schema: launchplay.game/v1
   id: com.example.my-game            # reverse domain name; never change it later
   title: My Game
   tagline: A one-line pitch
   descriptionFile: description.md   # Markdown, next to this file
   developer: Example Studio
   releaseDate: "2026-05-01"
   genres: [platformer, Pixel art]
   media:
     poster: art/poster.jpg
     hero: art/hero.jpg
     screenshots: [art/shot-1.jpg, art/shot-2.jpg]
   builds:
     - platform: windows
       version: "1.0.0"
       url: https://github.com/example/my-game/releases/download/v1.0.0/my-game-windows.zip
       executable: MyGame.exe
     - platform: macos
       arch: universal
       version: "1.0.0"
       url: https://github.com/example/my-game/releases/download/v1.0.0/my-game-macos.zip
       executable: My Game.app
   locales:
     ru:
       title: Моя игра
       descriptionFile: description.ru.md
   ```

4. Check it: in LaunchPlay, **Add game → Link to a game or catalog…** and paste the folder link (`https://github.com/example/my-game/tree/main/launchplay`). The preview shows what players will see. Nothing is added until you press a button.
5. Ask a catalog maintainer to add one line to their catalog (see [Linking from a catalog](#linking-from-a-catalog)), or share the link itself: anyone can add the game by it.

## Where the manifest lives

The manifest is a JSON, YAML or TOML document; the format is taken from the extension (`.json`, `.yaml`/`.yml`, `.toml`). It can be:

| Where | Example | Notes |
| --- | --- | --- |
| A **game folder** with `meta.json` / `meta.yaml` / `meta.yml` / `meta.toml` | `https://games.example.com/my-game/` | The launcher tries these names in order. Art and files are next to it. |
| A **GitHub repository folder** | `example/my-game/launchplay@main` | Read from `raw.githubusercontent.com`. Public repositories only. |
| **Any manifest file** by URL | `https://cdn.example.com/my-game.json` | Any name; on any server, in another repository, in a release. |
| **Inline** in a catalog | `"game": { … }` | For catalogs that keep everything in one file. |

**Links inside the manifest are relative to the manifest file** (for inline games, to the catalog). `poster: art/poster.jpg` next to `meta.yaml` works; so do `../shared/poster.jpg` and absolute `https://…` links. Allowed schemes: `https://`, `http://` and `file://` (local catalogs).

Large files (builds, videos) are better served from GitHub Releases or a CDN; `builds[].url` can be any URL.

## Linking from a catalog

A catalog entry has an `id` and exactly one of `manifest`, `folder`, `github` or `game` ([catalogs.md](catalogs.md#games)). All of these work:

```jsonc
"games": [
  // a folder in the catalog's own repository or server (relative to the catalog)
  { "id": "com.example.my-game", "folder": "games/my-game" },
  // a manifest file next to the catalog, or anywhere on the web
  { "id": "com.example.my-game", "manifest": "games/my-game.yaml" },
  { "id": "com.example.my-game", "manifest": "https://games.example.com/my-game/meta.json" },
  // a folder in any GitHub repository, optionally at a branch, tag or commit
  { "id": "com.example.my-game", "github": "example/my-game/launchplay@v1.0.0" },
  { "id": "com.example.my-game", "folder": "https://github.com/example/my-game/tree/main/launchplay" },
  // a manifest file in any GitHub repository: a github.com page link, or github:owner/repo/path/file
  { "id": "com.example.my-game", "manifest": "https://github.com/example/my-game/blob/main/launchplay/meta.yaml" },
  { "id": "com.example.my-game", "github": "example/my-game/launchplay/game.toml@v1.0.0" }
]
```

- A `github` value that ends with `.json`, `.yaml`, `.yml` or `.toml` is that file; anything else is a folder in which `meta.*` is looked up. `"meta": "game.toml"` on a `folder` or `github` entry names another file in the folder.
- The entry's `id` must equal the manifest's `id`. Inside a folder (`folder`, `github`, `game`) the manifest may leave `id` out; the entry names the game.
- `title`, `titles`, `poster` and `genres` on the entry are optional: they let the catalog show the game before its manifest is read. When any of `title`, `poster`, `genres` is missing, the launcher reads the manifest while syncing and takes them (and the translated titles) from it.
- Translated titles on the entry: `"titles": { "ru": "Моя игра", "de": "Mein Spiel" }` (or `"locales": { "ru": { "title": "…" } }`, like in a manifest).

## Fields

Only `title` and `media.poster` are required (plus `id` outside a folder). Everything else is optional but makes the game look complete.

### About the game

| Field | Type | Meaning |
| --- | --- | --- |
| `schema` | `"launchplay.game/v1"` | Recommended. Another value is rejected. |
| `id` | string | Stable unique id, reverse domain style: `io.studio.game-name`. It is the game's identity in every library and every catalog: **never change it.** |
| `title` | string | Name in the default language (usually English). |
| `tagline` | string | One short line under the title on the game page. |
| `description` | string | Description in Markdown. Used when there is no `descriptionFile` or it cannot be read. |
| `descriptionFile` | link | A Markdown file with the description, relative to the manifest. Wins over `description`. See [Descriptions in Markdown](#descriptions-in-markdown). |
| `locales` | object | Title, tagline and description in other languages. See [Languages](#languages). |
| `developer` | string | Studio or author. |
| `publisher` | string | |
| `releaseDate` | `YYYY-MM-DD` | Quote it in YAML/TOML so it stays a string: `"2026-05-01"`. |
| `genres` | list | Standard slugs (`rpg`, `platformer`, `open-world`, …, shown translated) mixed with any custom strings (shown as written). The list of slugs is in [storage.md](storage.md#genres). |
| `tags` | list | Free-form tags: `Co-op`, `Controller`, `Pixel art`. |
| `ageRating` | string | `"12+"`, `"PEGI 16"`, `"E"`. |
| `players` | object | `{ min: 1, max: 4, online: true }`. |
| `website` | link | The game's home page. |
| `security` | claim or list | "Scanned and clean" claims; see [catalogs.md](catalogs.md#security-claims). LaunchPlay shows them and never trusts them. |

### Media (`media`)

| Field | Meaning | Recommended size |
| --- | --- | --- |
| `poster` | **Required.** Portrait cover for library cards. | 2:3, 600×900 or larger, JPEG/PNG/WebP |
| `hero` | Wide backdrop of the game page and the home screen. Defaults to the poster. | 16:9, 1920×1080 |
| `logo` | Transparent title logo drawn over the hero. | PNG with alpha, ~800 px wide |
| `screenshots` | List of screenshots. | 16:9, 1280×720 or larger |
| `videos` | `[{ title, url, thumbnail }]`: trailers. `url` is a direct `.mp4`/`.webm` link (a GitHub release asset works). | H.264 or VP9 |
| `accentColor` | Tint shown while the art loads: `"#c2410c"`, `"hsl(12, 70%, 50%)"`. | |

Pictures are downloaded and cached when the game is added, so the library works offline.

### Builds (`builds`)

One entry per downloadable build. The launcher picks the build for the player's system: same OS first (exact `arch`, then `universal`), then builds for other platforms that a plugin can run (Wine for Windows games on macOS/Linux, emulators for consoles).

| Field | Meaning |
| --- | --- |
| `platform` | **Required.** `windows`, `macos`, `linux`, or another platform id: `dos`, `nes`, `snes`, `gba`, `sega-genesis`, `ps1`, `psp`, … ([plugins.md](plugins.md#in-the-game-manifest)). |
| `url` | **Required.** Download link: an archive (`.zip`, `.tar.gz`, …) or a single file. |
| `executable` | **Required.** What to start, relative to the unpacked build: `Game.exe`, `My Game.app`, `bin/game`, `game.sh`, or the ROM for emulators. |
| `version` | Shown in the UI; a new version in the manifest shows players an **Update** button. Default `"1.0"`. |
| `arch` | `x64`, `arm64` or `universal`. |
| `install` | `archive` (unpack) or `file` (keep the downloaded file). Guessed from the URL when left out. |
| `args` | Command-line arguments: a list or a string. `{installDir}`, `{home}`, `{appData}`, `{documents}` are substituted. |
| `sizeBytes` | Download size, shown before installing. |
| `sha256` | Hash of the download. Lets security claims with `sha256` match this build. |
| `runner` | Preferred plugin id when several could run the build. |
| `launch` | How to start the build on each kind of host (scripts, Wine, environment variables): [plugins.md → Launch scenarios](plugins.md#launch-scenarios). |
| `setup` | What to run once after downloading (an installer, a script): [plugins.md → Setup after install](plugins.md#setup-after-install). |
| `update` | How to update an installed copy to this `version` (the game's updater, a patch script) instead of downloading the build again: [plugins.md → Updates](plugins.md#updates). |
| `security` | Claims about this build's file. |

Builds without `platform`, `url` or `executable` are skipped, not fatal.

### Saves (`saves`)

Where the game keeps its save files, so LaunchPlay can back them up before an uninstall and restore them later.

```yaml
saves:
  - platform: windows                # windows | macos | linux | all
    path: "{appData}/Example Studio/My Game/Saves/*"
  - platform: macos
    path: "{home}/Library/Application Support/My Game/saves/*.sav"
  - platform: all
    path: "{installDir}/saves/*"
```

Variables: `{home}`; `{appData}` (Windows `%APPDATA%`, macOS `~/Library/Application Support`, Linux `$XDG_CONFIG_HOME` or `~/.config`); `{documents}` (`~/Documents`); `{installDir}` (the game's install folder). `*` and `?` match within a folder name, `**` across folders (`saves/**/*.sav`); a path without wildcards backs up the whole folder.

## Languages

The top-level `title`, `tagline` and `description` (or `descriptionFile`) are the default texts, usually English. Translations go under `locales`, keyed by locale:

```yaml
title: Ashen Crown
tagline: An RPG about a crown that burns its owners
descriptionFile: description.md
locales:
  ru:
    title: Пепельная корона
    tagline: RPG о короне, которая сжигает своих владельцев
    descriptionFile: description.ru.md
  de:
    tagline: Ein Rollenspiel über eine Krone, die ihre Träger verbrennt
    description: Eine offene Welt, eine verzweigte Geschichte …
  pt-BR:
    title: Coroa de Cinzas
```

- Keys are BCP 47 locales: `ru`, `de`, `ja`, `zh`, `pt-BR`, `zh-Hant` (`pt_BR` is read as `pt-BR`).
- The UI picks the locale of its language: the same locale, then the same base language (`pt-BR` for Portuguese, `zh-Hant` for `zh`). Without one it shows the default texts.
- Every field is optional and falls back to the default one, field by field: a locale with only `title` still shows the default description.
- Each locale has `title`, `tagline`, `description` and `descriptionFile`. Other fields (art, builds) are the same in every language.
- The library is searched and sorted by the title shown, so translated titles also work in search.
- LaunchPlay's own UI languages today: `en`, `ru`, `es`, `de`, `it`, `fr`, `ja`, `ko`, `zh`, `vi`. Other locales are kept and used once the UI supports them.

## Descriptions in Markdown

A description is Markdown, whether it is written inline in `description` or kept in a file linked by `descriptionFile` (top level or per locale). A file is easier to edit and review, and can be the same text as your store page.

```
launchplay/
├── meta.yaml
├── description.md        # descriptionFile: description.md
├── description.ru.md     # locales.ru.descriptionFile: description.ru.md
└── art/…
```

- Supported: headings, paragraphs, bullet and numbered lists, **bold**, *italic*, `code`, code blocks, quotes, horizontal rules and links. Raw HTML is shown as text. Images inside the description are not shown: put them in `media.screenshots`.
- Relative links in the file (`[manual](docs/manual.md)`) are made absolute against the file, so they keep working. Only `http(s)` and `mailto` links open, in the system browser.
- The file is read when the game is previewed, added or refreshed, and its text is stored with the game, so the description works offline. A change to the file alone is picked up on the next refresh.
- If the file cannot be read (404, network error), the inline `description` of the same locale is shown, then the default one. Files are UTF-8; up to 256 KB is read.
- Start the file with the text itself: the game page already shows the title above it, so a `# Title` heading is not needed.

## Rules and limits

- Unknown fields are ignored, so a manifest can carry your own data.
- Malformed optional parts (a bad link, an unknown locale key, a build without `url`) are dropped instead of failing the whole manifest. Missing `title` or `media.poster`, or an `id` that does not match the catalog entry, makes the game fail to load; the catalog shows why.
- Links are fetched without credentials: files in private repositories cannot be read. A `raw.githubusercontent.com/…?token=…` link expires soon.
- Metadata of added games is read again after every catalog refresh (and every hour for games added by link). A new `version` in a build offers players an update; the rest (texts, art) is updated silently.

## A badge for your README

Once the manifest is published, add a **Play on LaunchPlay** button to your repository's README: it opens the game in LaunchPlay (the same preview as **Add by link**; nothing installs without the player's click). Put the manifest's location after `?url=`: `owner/repo` when `meta.yaml` is in the repository root, `owner/repo/launchplay` for a folder, `owner/repo/launchplay@main` for a branch, or an https link to the manifest. An **Install LaunchPlay** button next to it helps players who do not have the app yet.

```markdown
[![Play on LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play.svg)](https://criticmind.ai/launchplay/open/?url=owner/repo/launchplay)
[![Install LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install.svg)](https://github.com/criticmind/launchplay/releases/latest)
```

Large buttons, HTML for a centered block and the link format are in [badges.md](badges.md); the [badge builder](https://criticmind.ai/launchplay/) writes the code for your link.

## Checklist

- [ ] `id` is reverse-domain, lowercase, and will never change.
- [ ] `title`, `media.poster` (2:3) and `media.hero` (16:9) are set; links resolve from the manifest's location.
- [ ] Each build has `platform`, `url`, `executable` and `version`; the archive layout matches `executable` (open the zip and check the path).
- [ ] macOS `.app` builds are zipped so the bundle keeps its executable bit; Linux binaries and `.sh` scripts too.
- [ ] `saves` lists where saves are on each platform.
- [ ] Translations under `locales`, and description files exist at the linked paths.
- [ ] The game opens in **Add game → Link to a game or catalog…** with the right title, art, description and "how it runs here".
- [ ] The README has the **Play on LaunchPlay** and **Install LaunchPlay** badges, and the Play badge opens the game ([A badge for your README](#a-badge-for-your-readme)).

## A prompt for an LLM

Copy the text below into Claude, ChatGPT or another assistant, and attach or paste what it needs: your repository (or its file list and README), the release page with download links, and your art files' paths. It writes the manifest and description files for you; review them, then check with the link dialog as in step 4 of [Quick start](#quick-start).

````text
You are helping me publish my game in LaunchPlay, a desktop game launcher. Write the
LaunchPlay game manifest (format "launchplay.game/v1") and Markdown description files
for my game, following these rules exactly.

OUTPUT
- A file `launchplay/meta.yaml` (YAML), plus `launchplay/description.md` and one
  `launchplay/description.<locale>.md` per translation I ask for.
- Links inside meta.yaml are relative to meta.yaml (e.g. `art/poster.jpg`,
  `../media/hero.png`) or absolute https:// URLs. Never invent URLs: if you do not know a
  link (a download, a picture), write `TODO` and list it at the end.

MANIFEST FIELDS
- schema: launchplay.game/v1
- id: stable reverse-domain id, lowercase, e.g. io.<studio>.<game-name>. Ask me if unsure;
  it must never change once published.
- title (required), tagline (one short line), developer, publisher, releaseDate
  ("YYYY-MM-DD" in quotes), website.
- descriptionFile: description.md   (the description lives in Markdown files, not inline;
  also add a short plain `description` of 1-2 sentences as a fallback)
- genres: a list; prefer these standard slugs where they fit: action, adventure, rpg,
  strategy, tactics, shooter, fighting, platformer, puzzle, racing, sports, simulation,
  management, sandbox, open-world, survival, horror, stealth, roguelike, metroidvania,
  arcade, rhythm, party, card, board, visual-novel, casual, educational, mmo. Any other
  genre may be added as a plain string.
- tags: free-form, e.g. "Co-op", "Controller", "Pixel art".
- ageRating, players: { min, max, online }.
- media (required: poster):
    poster: 2:3 portrait cover; hero: 16:9 backdrop; logo: transparent PNG (optional);
    screenshots: list; videos: [{ title, url (direct .mp4/.webm), thumbnail }];
    accentColor: a CSS color matching the art.
- builds: one per downloadable file:
    platform: windows | macos | linux | or a console/platform id (dos, nes, snes, gba,
      sega-genesis, ps1, psp, ...)
    arch: x64 | arm64 | universal (optional)
    version: the release version, quoted
    url: direct download link (e.g. a GitHub release asset)
    executable: path of the program to start inside the unpacked archive, e.g.
      "MyGame.exe", "My Game.app", "bin/mygame", "start.sh"; for a single-file build the
      file name. Check it against the archive contents I give you.
    install: archive (zip/tar, unpacked) or file (kept as downloaded) - only if not obvious
    args: list of command-line arguments (optional)
    sizeBytes and sha256 of the download, if I give them
- saves: where the game stores saves, per platform (windows | macos | linux | all), with
  variables {home}, {appData}, {documents}, {installDir} and a * wildcard for files,
  e.g. "{appData}/Studio/Game/Saves/*". Derive them from the engine/code if you can
  (Unity: Application.persistentDataPath; Godot: user://; Unreal: Saved/SaveGames), and
  say how you derived them.
- locales: translations by BCP 47 key (ru, de, fr, es, it, ja, ko, zh, vi, pt-BR ...):
    <locale>: { title, tagline, descriptionFile: description.<locale>.md }
  Only add a translated title if the game is really sold under that name; otherwise
  translate only the tagline and description.

DESCRIPTION FILES (Markdown)
- Start with 1-2 paragraphs that sell the game; no "# Title" heading (the launcher shows
  the title). Then optional "## Features" with a short bullet list, and "## Controls" or
  "## Requirements" if useful.
- Supported Markdown: headings, paragraphs, lists, bold, italic, code, quotes, links.
  No images and no HTML.
- Translations must say the same as the default text, written naturally in that language.

FINALLY
- Print the files, then a list of every TODO and every assumption you made.
- Then give the Markdown to paste at the top of my README: a "Play on LaunchPlay" badge
  that opens the game, and an "Install LaunchPlay" badge for players without the app.
  Replace <owner>/<repo>/launchplay with where meta.yaml lives (owner/repo for the
  repository root, add @<branch> for a branch other than the default):
    [![Play on LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play.svg)](https://criticmind.ai/launchplay/open/?url=<owner>/<repo>/launchplay)
    [![Install LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install.svg)](https://github.com/criticmind/launchplay/releases/latest)
  Larger buttons: play-large.svg and install-large.svg instead of play.svg and
  install.svg.
- Then show the line a catalog maintainer adds to their catalog, e.g.
  { "id": "<id>", "github": "<owner>/<repo>/launchplay" }
  and remind me to test the folder link in LaunchPlay via
  "Add game -> Link to a game or catalog...".

The full format is documented at
https://github.com/criticmind/launchplay/blob/main/docs/game-metadata.md

MY GAME
<paste here: repository link or file list, README / store text, release page with
download links, art file names, languages wanted>
````
