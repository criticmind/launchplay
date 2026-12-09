# LaunchPlay test catalog

A local catalog for trying out the catalog format ([docs/catalogs.md](../../docs/catalogs.md)). Connect it with **Choose file…** on the Catalogs page, or by pasting its path (`…/launchplay/catalog/test/catalog.json`). The launcher re-reads it whenever the file changes, so it is handy for editing a catalog and watching the result.

It shows every kind of game entry, reusing the demo catalog's art and builds:

| Game | Entry | Metadata |
|---|---|---|
| Starfall Drift | `manifest` | [`../demo/games/starfall-drift/manifest.json`](../demo/games/starfall-drift/manifest.json) |
| Hollow Pines | `game` (inline, with a launch scenario) | in `catalog.json` |
| Neon Courier | `folder` | [`games/neon-courier/meta.yaml`](games/neon-courier/meta.yaml) with `game.zip` next to it; a setup step runs after unpacking |
| Ashen Crown | `github` | [`games/ashen-crown/meta.toml`](games/ashen-crown/meta.toml), read from this repository on GitHub |

It also links to other catalogs (`catalogs`): [`classics/catalog.yaml`](classics/catalog.yaml), a second local catalog in YAML with its own cover and banner, and the demo catalog (by a relative link and by its GitHub URL). They appear under the games as catalog cards with a preview.

And the source info (icon, cover, banner, links, maintainer, license, refresh interval) and security claims: a clean scan that matches the build (Starfall Drift), a build-level claim (Hollow Pines), a warning (Neon Courier) and a scan of a file that is not one of the builds (Ashen Crown).
