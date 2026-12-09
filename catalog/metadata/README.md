# Demo game details source

A static source for the **Game details lookup** plugin: one file per game in the [`launchplay.metadata/v1`](../../docs/metadata.md#response-format-launchplaymetadatav1) format, named by the game's slug. It covers the games of the [demo catalog](../demo) and links to their art there.

Add this link in **Settings → Plugins → Game details lookup → Source links**:

```
https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/metadata/{{slug}}.json
```

Then add a game from disk named, for example, `hollow-pines` or `Tidecaller.zip`: the dialog finds its description and art. A name without a file here is a 404, which the launcher reads as "nothing found".

To serve your own static source, put `<slug>.json` files (and images next to them, linked relatively) on any web server or GitHub repository.
