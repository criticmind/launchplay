/**
 * Game genres.
 *
 * A genre is stored as a plain string. Standard genres are stored as an English slug
 * ("action", "open-world") and shown translated into the UI language; any other string is a
 * custom genre and is shown exactly as written ("Soulslike", "Космосим"). Both kinds live in
 * the same `genres` list of a manifest or catalog entry.
 *
 * Catalogs and metadata sources may also write a standard genre by its English name or a
 * common alias ("Action", "Role-playing"): it is read as the slug.
 */

export interface StandardGenre {
  /** Stored value: lowercase English, words joined with "-". */
  id: string
  /** English name; also the i18n key the UI translates. */
  label: string
  /** Other spellings read as this genre (compared case-insensitively). */
  aliases?: string[]
}

export const STANDARD_GENRES: StandardGenre[] = [
  { id: 'action', label: 'Action' },
  { id: 'adventure', label: 'Adventure' },
  { id: 'rpg', label: 'RPG', aliases: ['role-playing', 'role playing', 'role-playing game', 'roleplaying'] },
  { id: 'strategy', label: 'Strategy' },
  { id: 'tactics', label: 'Tactics', aliases: ['tactical'] },
  { id: 'shooter', label: 'Shooter', aliases: ['shoot em up', "shoot 'em up", 'shmup'] },
  { id: 'fighting', label: 'Fighting', aliases: ['fighter'] },
  { id: 'platformer', label: 'Platformer', aliases: ['platform'] },
  { id: 'puzzle', label: 'Puzzle' },
  { id: 'racing', label: 'Racing' },
  { id: 'sports', label: 'Sports', aliases: ['sport'] },
  { id: 'simulation', label: 'Simulation', aliases: ['simulator', 'sim'] },
  { id: 'management', label: 'Management', aliases: ['tycoon'] },
  { id: 'sandbox', label: 'Sandbox' },
  { id: 'open-world', label: 'Open world' },
  { id: 'survival', label: 'Survival' },
  { id: 'horror', label: 'Horror', aliases: ['survival horror'] },
  { id: 'stealth', label: 'Stealth' },
  { id: 'roguelike', label: 'Roguelike', aliases: ['rogue-like', 'roguelite', 'rogue-lite'] },
  { id: 'metroidvania', label: 'Metroidvania' },
  { id: 'arcade', label: 'Arcade' },
  { id: 'rhythm', label: 'Rhythm', aliases: ['music', 'rhythm game'] },
  { id: 'party', label: 'Party', aliases: ['party game'] },
  { id: 'card', label: 'Card game', aliases: ['card', 'cards'] },
  { id: 'board', label: 'Board game', aliases: ['board', 'tabletop'] },
  { id: 'visual-novel', label: 'Visual novel', aliases: ['vn'] },
  { id: 'casual', label: 'Casual' },
  { id: 'educational', label: 'Educational', aliases: ['education'] },
  { id: 'mmo', label: 'MMO', aliases: ['mmorpg', 'massively multiplayer'] }
]

const BY_ID = new Map(STANDARD_GENRES.map((g) => [g.id, g]))

/** "Open World", "open_world" and "open-world" all become "open-world". */
function key(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
}

const LOOKUP = new Map<string, string>()
for (const g of STANDARD_GENRES) for (const name of [g.id, g.label, ...(g.aliases ?? [])]) LOOKUP.set(key(name), g.id)

/** The standard genre with this id, or undefined for a custom genre. */
export function standardGenre(id: string): StandardGenre | undefined {
  return BY_ID.get(id)
}

/**
 * The stored form of a genre name: the slug of a standard genre when the name is its slug,
 * English name or an alias, otherwise the name itself, trimmed. `extra` can recognize more
 * spellings, such as the translated names the UI shows.
 */
export function toGenreId(name: string, extra?: (name: string) => string | undefined): string {
  const trimmed = name.trim().replace(/\s+/g, ' ')
  return LOOKUP.get(key(trimmed)) ?? extra?.(trimmed) ?? trimmed
}

/** Stored form of a list of genres: empty entries dropped, duplicates (in any spelling) merged. */
export function normalizeGenres(names: readonly string[], extra?: (name: string) => string | undefined): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const name of names) {
    const id = toGenreId(name, extra)
    const k = id.toLowerCase()
    if (!id || seen.has(k)) continue
    seen.add(k)
    out.push(id)
  }
  return out
}
