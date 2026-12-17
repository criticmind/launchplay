# Badges and launchplay:// links

A game or catalog can carry a button in its README that opens it in LaunchPlay, and a second one that leads to the LaunchPlay download:

[![Play on LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play.svg)](https://criticmind.github.io/launchplay/open/?url=criticmind/launchplay/catalog/demo)
[![Install LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install.svg)](https://github.com/criticmind/launchplay/releases/latest)

[![Play on LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play-large.svg)](https://criticmind.github.io/launchplay/open/?url=criticmind/launchplay/catalog/demo)
[![Install LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install-large.svg)](https://github.com/criticmind/launchplay/releases/latest)

The [badge builder](https://criticmind.github.io/launchplay/) makes the code for your link; or copy it from below and replace `owner/repo`.

## Play on LaunchPlay

Replace `owner/repo` with what the app should open, URL-encoded if it has `?`, `&` or `#` in it:

| `url=` | Opens |
|---|---|
| `owner/repo` | the repository root: a game when it has `meta.json` (`.yaml`, `.yml`, `.toml`), otherwise a catalog when it has `catalog.json` |
| `owner/repo/path/to/game@branch` | the same for a folder of the repository, at a branch or tag |
| `https://github.com/owner/repo/blob/main/games/hero.yaml` | a manifest or catalog file on GitHub |
| `https://example.com/games/hero/` | a game folder or a catalog folder on your own server |
| `https://example.com/catalog.json` | a manifest or catalog file on your own server |

These are the links **Add by link** accepts ([catalogs.md](catalogs.md#adding-by-link)), except local paths and `file:` links, which a web page may not hand to the app.

Markdown, small:

```markdown
[![Play on LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play.svg)](https://criticmind.github.io/launchplay/open/?url=owner/repo)
```

Markdown, large:

```markdown
[![Play on LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play-large.svg)](https://criticmind.github.io/launchplay/open/?url=owner/repo)
```

HTML (e.g. to center it in a README):

```html
<p align="center">
  <a href="https://criticmind.github.io/launchplay/open/?url=owner/repo"><img src="https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play-large.svg" alt="Play on LaunchPlay"></a>
</p>
```

## Install LaunchPlay

Markdown, small:

```markdown
[![Install LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install.svg)](https://github.com/criticmind/launchplay/releases/latest)
```

Markdown, large:

```markdown
[![Install LaunchPlay](https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install-large.svg)](https://github.com/criticmind/launchplay/releases/latest)
```

Both side by side:

```html
<p align="center">
  <a href="https://criticmind.github.io/launchplay/open/?url=owner/repo"><img src="https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/play-large.svg" alt="Play on LaunchPlay"></a>
  <a href="https://github.com/criticmind/launchplay/releases/latest"><img src="https://raw.githubusercontent.com/criticmind/launchplay/main/docs/badges/install-large.svg" alt="Install LaunchPlay"></a>
</p>
```

## How it works

```
README badge ──https──▶ criticmind.github.io/launchplay/open/?url=owner/repo
                              │  (the page hands the link to the app)
                              ▼
                        launchplay://open?url=owner%2Frepo
                              │  (the OS starts LaunchPlay or brings it to the front)
                              ▼
                        Add by link: game preview (Install / Add to library)
                                     or catalog preview (Add catalog / single games)
```

- **Why a web page in between.** GitHub removes links with custom schemes such as `launchplay://` from READMEs, so a badge links to an https page ([`site/open`](../site/open/index.html), published by [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) to GitHub Pages). The page asks the browser to open `launchplay://open?url=…`; it also has an **Open in LaunchPlay** button, a **Get LaunchPlay** link for people without the app, and **Copy link** for pasting into **Add by link** by hand. On your own web site you can link to `launchplay://open?url=…` directly.
- **Nothing runs by itself.** The app opens the same preview as **Add by link**: adding, installing and launching wait for the user's button. Only http(s), `github:` and `owner/repo` links are taken from outside; local paths and `file:` links are refused.
- **The link format.** `launchplay://open?url=<link>` (`launchplay://add?url=…` is the same). The app also reads `https://criticmind.github.io/launchplay/open/?url=<link>` if one is passed to it.
- **Registration.** macOS reads the scheme from the app's Info.plist (`protocols` in [`electron-builder.yml`](../electron-builder.yml)); Windows registers it for the user at each start; on Linux the app writes a hidden `~/.local/share/applications/launchplay-url-handler.desktop` that runs the AppImage (or the unpacked binary) and makes it the `x-scheme-handler/launchplay` handler with `xdg-mime`. A development run (`make dev`) registers nothing, so links keep going to the installed app; `LAUNCHPLAY_DEV_PROTOCOL=1` makes it register itself (Windows and Linux).
- **One window.** A link that arrives while LaunchPlay runs goes to the running app (`second-instance` on Windows and Linux, `open-url` on macOS), which comes to the front and opens the link.
- **Trying it without the app.** `npm run web` reads a link from the page address: `http://localhost:5173/?open=launchplay%3A%2F%2Fopen%3Furl%3Downer%252Frepo`.
- Implementation: [`src/shared/deeplink.ts`](../src/shared/deeplink.ts) (link format and checks), [`src/main/index.ts`](../src/main/index.ts) (registration, single instance, `takeOpenLink` and the `open-link` event), [`src/main/url-handler.ts`](../src/main/url-handler.ts) (Linux), [`src/renderer/src/store.tsx`](../src/renderer/src/store.tsx) (opens the link dialog).

## The badge files

The SVGs in [`docs/badges`](badges) are generated by [`scripts/badges.mjs`](../scripts/badges.mjs) (`npm run badges`) in the brand colors of the app icon: `play.svg` and `install.svg` in the shape of shields.io badges (20 px high), `play-large.svg` and `install-large.svg` as larger buttons (32 px). They are linked from `raw.githubusercontent.com`, so they show up in any README once this repository is public. While it is private, GitHub can show them only to people who can read it; the Pages site keeps its own copies.

## Publishing the pages

Once per repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**. The workflow then publishes `site/` on every change to it or to the badges. If the site lives at another address, change `OPEN_PAGE_URL` in `src/shared/deeplink.ts` and `site/links.js`, and the links above.
