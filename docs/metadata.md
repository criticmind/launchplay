# Game details lookup (metadata plugins)

A game added from disk starts with little more than a name guessed from its file. The **Game details lookup** plugin (`launchplay.metadata`, built in) fills in the rest: title, description, developer, genres and tags, poster, backdrop, screenshots and videos. It asks **sources** that the user adds as plain links; any server or static file host that answers in the format below can be a source.

Types: [`src/shared/metadata.ts`](../src/shared/metadata.ts). Plugin: [`src/main/plugins/metadata.ts`](../src/main/plugins/metadata.ts).

## Where it is used

- **Add a game from disk.** The dialog searches for the guessed title as soon as it opens (option *Search when adding a game from disk*). Picking a result fills the title, developer, genres and poster in the form; everything stays editable. On import the description, art and videos of the result are added to the game, and what the user left in the form wins over the result.
- **Game page.** *More → Find game details…* searches again, shows the picked result and lets the user choose which parts to take: *Title and description*, *Genres and tags*, *Poster and screenshots*, *Videos*. This works for games from catalogs too.
- **Refresh.** The game remembers where its details came from (*Details from* on the Overview tab, *Game details* on the Files tab). *Update details from …* fetches the same result again and opens it for review before applying, with the parts taken last time preselected.

## Setting up sources

**Settings → Plugins → Game details lookup → Source links**: one link per line. Lines starting with `#` are skipped, so a source can be turned off without deleting it.

| Placeholder | Replaced with |
| --- | --- |
| `{{query}}` | the search text (by default the game title) |
| `{{game_name}}` | the game's current title (the search text when there is no game yet) |
| `{{slug}}` | the search text as a file name: `Hollow Pines!` → `hollow-pines` |
| `{{game_id}}` | the library id of the game, empty when adding |

Values are URL-encoded; spaces inside the braces are allowed (`{{ query }}`). Examples:

```
https://games.example.com/api/search?q={{query}}&limit=10
https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/metadata/{{slug}}.json
file:///Users/me/Games/metadata/{{slug}}.json
```

The second line is a working **static source** in this repository ([`catalog/metadata`](../catalog/metadata)): one JSON file per game, found by slug. It covers the games of the demo catalog.

Other options: *Results per source* (default 10) and *Wait for a source* (seconds, default 15). The plugin shows *Needs setup* until it has at least one source.

All sources are asked at once with a `GET` request (Electron's network stack: system proxy, `file:` URLs work). A source that answers **404** found nothing; any other failure is shown under the results with the source's name, and the other sources' results are still shown.

## Response format: `launchplay.metadata/v1`

```json
{
  "schema": "launchplay.metadata/v1",
  "provider": { "name": "Open Games DB", "homepage": "https://games.example.com" },
  "results": [
    {
      "id": "hollow-pines",
      "title": "Hollow Pines",
      "tagline": "A quiet horror story in a snowbound forest",
      "description": "You are the keeper of a forest station…",
      "developer": "Mossbyte",
      "publisher": "Mossbyte",
      "releaseDate": "2024-10-31",
      "genres": ["horror", "adventure"],
      "tags": ["Atmospheric", "Story rich"],
      "ageRating": "16+",
      "players": { "min": 1, "max": 1, "online": false },
      "website": "https://hollowpines.example.com",
      "platforms": ["windows", "macos"],
      "media": {
        "poster": "https://cdn.example.com/hp/poster.jpg",
        "hero": "https://cdn.example.com/hp/hero.jpg",
        "logo": "https://cdn.example.com/hp/logo.png",
        "screenshots": ["https://cdn.example.com/hp/1.jpg", "https://cdn.example.com/hp/2.jpg"],
        "videos": [{ "title": "Trailer", "url": "https://cdn.example.com/hp/trailer.mp4", "thumbnail": "https://cdn.example.com/hp/trailer.jpg" }],
        "accentColor": "#3a6ea5"
      },
      "url": "https://games.example.com/games/hollow-pines",
      "ref": "https://games.example.com/api/games/hollow-pines",
      "score": 0.97
    }
  ]
}
```

Only `title` is required in a result (`name` is accepted too). The fields mean the same as in a [game manifest](storage.md#catalog-and-manifest):

| Field | Meaning |
| --- | --- |
| `id` | The source's own id of the game. Used to find the same result again on refresh; without it the title is compared. Numbers are accepted. |
| `genres`, `tags` | Lists of strings. `categories` is read as more genres. Standard genres are best sent as slugs (`"horror"`), see [storage.md](storage.md#genres); other genres are kept as written. |
| `releaseDate` | `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. |
| `media.poster` | 2:3 cover. `hero` is the 16:9 backdrop; without it the first screenshot (or the poster) is used. |
| `media.videos` | Objects as above, or plain URLs. |
| `media.accentColor` | `#rgb`, `#rrggbb`, `rgb()` or `hsl()`. |
| `url` | The game's page on the source's site; the game page links to it. |
| `ref` | A URL that returns this one result in the same format. Refresh fetches it instead of searching again. |
| `score` | 0–1, how well the result matches; results of all sources are shown best first (exact title matches before everything). |
| `provider.name` | Shown as the source's name; without it the host name of the link is used. |

Leniency, so simple servers and static files work:

- the response may be the full document, a bare array of results, `{ "result": {…} }`, or a single result object;
- relative links are resolved against the request URL (static files can link to images next to them);
- only `http`, `https`, `file` and `data` links are kept; invalid entries are skipped, not fatal;
- a `schema` other than `launchplay.metadata/v1` is rejected.

## What is stored

Applying a result:

1. Its images (poster, hero, logo, screenshots, video thumbnails) are downloaded into `games/<id>/media/`, like catalog media.
2. The chosen parts are written into `games/<id>/manifest.json`. A part the result does not have keeps the game's current value, so a sparse source never wipes anything.
3. `games/<id>/metadata.json` keeps the result as applied (with the local image links) and `state.json` gets `metadata`:

```json
"metadata": {
  "pluginId": "launchplay.metadata",
  "template": "https://games.example.com/api/search?q={{query}}",
  "sourceName": "Open Games DB",
  "query": "Hollow Pines",
  "resultId": "hollow-pines",
  "ref": "https://games.example.com/api/games/hollow-pines",
  "url": "https://games.example.com/games/hollow-pines",
  "title": "Hollow Pines",
  "fields": ["info", "genres", "images"],
  "fetchedAt": "2026-12-09T10:30:00.000Z"
}
```

When a catalog later refreshes the manifest of a catalog game, the saved result is applied again on top, so the user's choice survives catalog updates. *Unlink* (Files tab) forgets the source and keeps the details.

## API

`searchMetadata({ query, gameName?, gameId?, sources? })` → `{ results, sources: [{ template, name, count, error? }] }`; `applyMetadata(id, candidate, { fields, query })`; `refreshMetadata(id)` → the current version of the linked result, or `null` when the source no longer has it; `unlinkMetadata(id)`. `importGame` takes `metadata: { candidate, fields, query }`. See [`src/shared/api.ts`](../src/shared/api.ts).

## For plugin authors

A plugin declares `"provides": ["metadata"]` in its descriptor and implements `searchMetadata(query, ctx)` and, for refresh, `lookupMetadata(link, ctx)` (see [plugins.md](plugins.md)). `ctx.fetch` is the app's fetch. Every enabled metadata plugin is asked by a search; results are merged.

## Not yet

- Metadata sources in `plugin.json` (external plugins without code), and adapters for APIs with other formats (write a small proxy that answers in this format meanwhile).
- Choosing single screenshots, or keeping a custom poster when taking *Poster and screenshots* on the game page.
- Caching videos.
