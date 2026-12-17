# Catalogs

A catalog is a document that lists games. The launcher connects it by URL (`https://`, `http://`) or as a file on this computer (`file://`, a plain path, or **Choose file…** on the *Sources* tab of the Catalogs page). It can be JSON, YAML or TOML; the format is taken from the extension (`.json`, `.yaml`/`.yml`, `.toml`), and a link without one is read as JSON.

A working example that uses every feature below is the local test catalog [`catalog/test/catalog.json`](../catalog/test/catalog.json). Types: `Catalog`, `CatalogInfo`, `CatalogEntry`, `GameRef` and `SecurityClaim` in [`src/shared/types.ts`](../src/shared/types.ts); parsing in [`src/main/backend/schema.ts`](../src/main/backend/schema.ts).

The Catalogs page has two tabs. **Games** lists the games of all connected catalogs as one list, sorted by title; a game listed by several catalogs shows once (it is added from the first one), and chips filter the list by catalog. **Sources** lists the connected catalogs with their game count, last update and next refresh, a *Refresh now* button and *Remove*; removing a catalog keeps the games already added to the library. Catalogs that the connected ones recommend (`catalogs`) are shown there too.

## The document (`launchplay.catalog/v2`)

```jsonc
{
  "schema": "launchplay.catalog/v2",
  "source": {
    "id": "nas-games",                 // suggested id; the launcher keeps it unique
    "name": "Home NAS",
    "description": "Games from the NAS in the living room",
    "icon": "icon.png",                // square; cached locally
    "poster": "poster.jpg",            // cover for catalog cards and the preview (2:3)
    "banner": "banner.jpg",            // wide background for the preview
    "homepage": "https://games.example",
    "links": [
      { "title": "Discord", "url": "https://discord.gg/…", "kind": "discord" }
    ],
    "maintainer": { "name": "Dima", "url": "https://…", "email": "…" },
    "license": "CC BY 4.0",
    "refresh": 3600                    // seconds between background refreshes
  },
  "updatedAt": "2026-12-09T10:00:00Z",
  "games": [ … ],
  "catalogs": [ … ]                    // other catalogs worth connecting, see below
}
```

- Every field of `source` except `name` is optional; without `name` the host name is used.
- `links[].kind` only picks an icon: `website`, `github`, `discord`, `chat`, `telegram`, `donate`, `rss`, `docs`; anything else gets a generic link icon. Only `http(s)` and `mailto` links are opened, in the system browser.
- `refresh` is clamped to 5 minutes … 7 days. Without it a remote catalog is re-fetched every hour.
- **v1 documents still work.** `launchplay.catalog/v1` had `id`, `name`, `description`, `maintainer` (a string) and `homepage` at the top level, and every game had a `manifest` link. Both shapes are read; a document without `schema` is read the same way.

## Games

Each entry has an `id` and exactly one of `manifest`, `game`, `folder` or `github`, which says where its metadata is:

| Field | Value | Metadata is read from | Links in it are relative to |
|---|---|---|---|
| `manifest` | URL of a manifest file | that file (JSON, YAML or TOML) | the file |
| `game` | the full manifest, inline | the catalog itself | the catalog |
| `folder` | URL of a game folder | `meta.json`, `meta.yaml`, `meta.yml` or `meta.toml` in it, the first that exists | the folder |
| `github` | `owner/repo[/path][@ref]` | the same files in that repository folder | the folder |

```jsonc
"games": [
  { "id": "io.northlight.starfall-drift", "manifest": "games/starfall-drift/manifest.json" },
  { "id": "dev.mossbyte.hollow-pines", "game": { "title": "Hollow Pines", "media": { … }, "builds": [ … ] } },
  { "id": "io.parcelpunk.neon-courier", "folder": "https://mydomain.com/gamefolder" },
  { "id": "com.emberfall.ashen-crown", "github": "criticmind/launchplay/catalog/test/games/ashen-crown@main" }
]
```

- The metadata is a game manifest, described for game developers in [game-metadata.md](game-metadata.md) ([`examples/manifest.example.json`](examples/manifest.example.json); builds, launch scenarios and plugins in [plugins.md](plugins.md)). Inside a `game`, `folder` or `github` entry the manifest may leave out `id`: the entry names the game. When it has one, it must match.
- **A game folder** holds the metadata file and the game's files next to it:

  ```
  https://mydomain.com/gamefolder/
  ├── meta.yaml          # or meta.json / meta.yml / meta.toml
  ├── setup.exe          # builds[].url: "setup.exe"
  ├── scripts/…
  └── art/poster.jpg     # media.poster: "art/poster.jpg"
  ```

  Plain HTTP has no directory listing, so the launcher tries the four names in order. `"meta": "game.toml"` on the entry names the file instead.
- **A manifest in another place.** `manifest` can be any URL: a file on another server, in a release, or in any GitHub repository, either as a github.com page (`https://github.com/owner/repo/blob/<ref>/path/game.yaml`) or as `github:owner/repo/path/game.yaml[@ref]`; both are read from `raw.githubusercontent.com`. A `github` value that ends with `.json`, `.yaml`, `.yml` or `.toml` is such a file too, and a `folder` that is a github.com folder link is read like `github`.
- **GitHub:** `owner/repo`, `owner/repo/sub/folder`, `owner/repo/sub/folder@v1.2` (a branch, tag or commit), `github:owner/repo`, or a `https://github.com/owner/repo/tree/<ref>/sub/folder` link. Without a ref the repository's default branch is used. Files are read from `raw.githubusercontent.com`; large builds are better linked from a release (`builds[].url` can be any URL).
- `title`, `poster` and `genres` on an entry are optional, and so are translated titles: `"titles": { "ru": "…" }` (or `"locales": { "ru": { "title": "…" } }`). Titles in the UI language are shown where they exist ([game-metadata.md](game-metadata.md#languages)).
- When `title`, `poster` or `genres` is missing, the launcher reads the metadata while syncing to fill it in (with the translated titles of its `locales`), so the catalog can be browsed before a game is added. An entry whose metadata cannot be read keeps its id as the title and a generated cover, records why (`unresolved`), and is read again on the next refresh even if the catalog itself did not change.
- Clicking a game in a catalog opens its preview (`previewCatalogGame`): art, description, screenshots, version, size and platforms, how it would run here, and **Install** (or **Download** for a single file without a setup step) next to **Add to library**. Its pictures are cached in `cache/previews/games/<id>/`; nothing is added until a button is pressed.
- Per-OS steps that must run after downloading (an installer, a script) are the build's `setup`: see [plugins.md](plugins.md#setup-after-install).
- **Private repositories.** Links are fetched without credentials. A `raw.githubusercontent.com/…?token=…` link only works for that one file and expires soon, so the files a catalog points to from a private repository (folders, manifests, pictures) cannot be read. Host catalogs publicly or use a local file for now.

## Adding by link

A game or a catalog can also be added from a single link, without connecting anything first: **Add game → Link to a game or catalog…** in the sidebar, **Link…** on the Library page, or a link dragged from a browser onto the window. The link can be:

| Link | Read as |
|---|---|
| a manifest file (`…/starfall.json`, `.yaml`, `.yml`, `.toml`) | a game, or a catalog when the document has a `games` list or a `launchplay.catalog/…` schema |
| a folder (`https://mydomain.com/gamefolder`, a local path) | a game when it holds `meta.json` (`meta.yaml`, `meta.yml`, `meta.toml`); otherwise a catalog when it holds `catalog.json` (`catalog.yaml`, `catalog.yml`, `catalog.toml`) |
| a GitHub repository or folder (`owner/repo`, `owner/repo/path@ref`, `github:…`, `https://github.com/owner/repo/tree/<ref>/path`) | the same as a folder, read from `raw.githubusercontent.com` |
| a GitHub file (`https://github.com/owner/repo/blob/<ref>/path/file.json`) | the same as a file, read from `raw.githubusercontent.com` |

- **A game** opens its preview with **Install** and **Add to library**. A manifest that has no `id` gets one from where it lives (`github.owner.repo.path`, `host.path`).
- **A catalog** opens the catalog preview: **Add catalog** connects it as usual, and clicking one of its games (up to the first 60) opens that game's preview to add only it, without connecting the catalog.
- A game added by link keeps the link in its state (`link: { url, gameId? }`, `gameId` when it is a game of a catalog) and is read again from it every hour, like games of connected catalogs; a changed build version shows an **Update**.
- **Add catalog** on the Sources tab also takes a folder or repository link and looks for `catalog.json` in it. A link to a game is refused there with a hint to add it as a game.
- The same dialog opens from a web page or a README badge through `launchplay://open?url=<link>` ([badges.md](badges.md)).
- Implementation: [`src/main/backend/links.ts`](../src/main/backend/links.ts) (`detectLink`, `linkEntry`); API `inspectLink`, `previewLinkGame`, `addFromLink`.

## Links to other catalogs

A catalog can recommend other catalogs. They are shown below its games as catalog cards (cover, name, description and an **Add** button); clicking a card opens a preview with the catalog's banner and cover, what it says about itself and its first games, and **Add catalog**. Nothing is connected until the user presses one of the buttons.

```jsonc
"catalogs": [
  {
    "url": "https://games.example/retro/catalog.json",   // required; relative links work
    "name": "Retro Shelf",
    "description": "Old games and demos from the nineties",
    "icon": "https://games.example/retro/icon.png",
    "poster": "https://games.example/retro/poster.jpg"
  },
  "https://raw.githubusercontent.com/someone/catalog/main/catalog.json"
]
```

- An entry is an object or just a URL. Only `url` is required; `name` falls back to the host name. These fields are what the listing catalog says, for the card; the preview reads the linked catalog itself (its `source.poster`, `source.banner`, …).
- Links that are not `http(s)` or `file`, a link to the catalog itself and duplicates are dropped. A card shows **Connected** when a catalog with that URL is already connected.
- The preview fetches the catalog without connecting it (`previewCatalog`): its first 12 games are completed from their metadata like on a sync, and its pictures are cached in `cache/previews/`, which is replaced on every preview.

## Security claims

A catalog (or the manifest's author) can say that a game's files were scanned for viruses or other malicious content. Checking is the catalog's responsibility: **LaunchPlay does not scan anything and does not verify the claims.**

```jsonc
"security": [
  {
    "scanner": "VirusTotal",          // required: who scanned
    "result": "clean",                // required: clean | warning | malicious
    "scannedAt": "2026-12-08T10:00:00Z",
    "report": "https://www.virustotal.com/gui/file/…",
    "sha256": "b62bb6…",              // the file that was scanned
    "note": "1 of 70 engines flags …"
  }
]
```

- `security` is a claim or a list of claims, on a catalog entry, at the top of a manifest, or on one build (`builds[].security`; then it is about that build's file). Claims with an unknown `result` or without `scanner` are dropped.
- A claim with `sha256` applies only when one of the game's builds has that hash. If none does (for example an older build was scanned), the game shows a grey "scan does not match the files" shield instead of a check mark.
- The UI shows a shield next to the game: green check for `clean`, orange for `warning`, red for `malicious` (the worst applying claim wins). Its tooltip lists the claims and always says that this is only the catalog's statement and not a guarantee.
- When a game is added, the entry's claims are added to the game's manifest, so they stay on the game page.

## Local index

Connected catalogs are kept in an SQLite database, `index.db` in the data folder ([storage.md](storage.md)), through `node:sqlite`, which is built into Node 22.13+ and Electron. It is not a native module, so nothing has to be rebuilt for each Electron version or unpacked from the app archive, unlike `better-sqlite3`.

- `sources`: one row per catalog: URL, kind (`remote` | `file`), what the catalog says about itself (`source`), the catalogs it links to, sync status and error, `etag`/`Last-Modified`, a hash of the last document, the file's mtime for local files, and when the next refresh is due.
- `entries`: the last good copy of every catalog's games, in order. Posters, icons and banners are cached as files in `catalogs/<id>/media/` and the index links to them (`lp-media:`), so catalogs browse offline.
- Adding a catalog fetches and validates it first; a bad link is reported and nothing is saved. Removing one deletes its rows and its media folder. Games already in the library stay.
- Catalogs kept by older versions as `catalogs/<id>/source.json` + `catalog.json` are moved into the index on first start and refreshed right away.

### Refreshing

- In the background the launcher checks once a minute which catalogs are due: a remote catalog `refresh` seconds after its last check (default one hour), a local file as soon as its modification time changes.
- Remote catalogs are fetched with `If-None-Match` / `If-Modified-Since`; a `304 Not Modified` or an unchanged document only moves the next refresh. **Refresh** on the Catalogs page always re-reads the catalog.
- A failed refresh keeps the previous copy and records the error, shown on the catalog's card.
- After every successful refresh, the metadata of library games from that catalog is read again (through their entry: manifest, inline, folder or GitHub). When it changed, the game's manifest and media are updated and an **Update** appears if the build version changed.
