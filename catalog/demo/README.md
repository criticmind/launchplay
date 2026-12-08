# LaunchPlay demo catalog

A sample catalog for trying the launcher out. The games are fictional and the art is generated.

Catalog URL: `https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/demo/catalog.json`

```
catalog.json                   # the catalog: one entry per game, links relative to this file
games/<slug>/manifest.json     # game manifest, media links relative to the manifest
games/<slug>/*.jpg             # poster (2:3), hero (16:9), screenshots
```

The format is described in [docs/storage.md](../../docs/storage.md#catalog-and-manifest).
To host your own catalog, copy this folder to any web server or GitHub repository and point the launcher at its `catalog.json`.
