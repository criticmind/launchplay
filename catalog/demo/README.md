# LaunchPlay demo catalog

A sample catalog for trying the launcher out. The games are fictional and the art is generated.

Catalog URL: `https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/demo/catalog.json`

```
catalog.json                   # the catalog: one entry per game, links relative to this file
games/<slug>/manifest.json     # game manifest, media links relative to the manifest
games/<slug>/*.jpg             # poster (2:3), hero (16:9), screenshots
builds/demo-game-*.zip         # the "game" every entry installs: a script that writes a save file
builds/src/                    # sources of those scripts
```

Every demo game installs the same tiny build. It takes the game title and a save folder as arguments (`{appData}/LaunchPlay Demo/<slug>`), writes `save-N.txt` there and shows a message until you close it. That folder is also the game's `saves` path, so save backups can be tried out.

The format is described in [docs/storage.md](../../docs/storage.md#catalog-and-manifest).
To host your own catalog, copy this folder to any web server or GitHub repository and point the launcher at its `catalog.json`.
