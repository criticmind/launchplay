import { DatabaseSync } from 'node:sqlite'
import type { CatalogEntry, CatalogInfo, CatalogRef, CatalogSource } from '../../shared/types'

/**
 * Local index of connected catalogs (data folder/index.db, SQLite through node:sqlite,
 * which is built into Electron's Node, so there is no native module to rebuild).
 *
 * The index keeps every source with its sync state and the last good copy of its games,
 * so catalogs browse offline and the launcher can search all of them at once. Media stays
 * in files (catalogs/<id>/media/), only links to it are stored here.
 */

/** A source as stored: what the UI sees plus the fields used to schedule refreshes. */
export interface SourceRow extends CatalogSource {
  info?: CatalogInfo
  /** Other catalogs the catalog links to. */
  catalogs?: CatalogRef[]
  /** updatedAt of the catalog document. */
  updatedAt?: string
  lastCheckedAt?: string
  etag?: string
  lastModified?: string
  /** sha256 of the last fetched document, to skip work when nothing changed. */
  contentHash?: string
  /** mtime of a local catalog file when it was last read (ms). */
  fileMtime?: number
  addedAt: string
}

const SCHEMA_VERSION = 2

type Row = Record<string, unknown>

export class CatalogIndex {
  private db: DatabaseSync

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
    this.migrate()
  }

  private migrate() {
    const version = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    if (version >= SCHEMA_VERSION) return
    if (version === 1) {
      this.db.exec(`ALTER TABLE sources ADD COLUMN catalogs TEXT; PRAGMA user_version = ${SCHEMA_VERSION};`)
      return
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sources (
        id              TEXT PRIMARY KEY,
        url             TEXT NOT NULL UNIQUE,
        kind            TEXT NOT NULL,
        name            TEXT NOT NULL,
        icon            TEXT,
        enabled         INTEGER NOT NULL DEFAULT 1,
        status          TEXT NOT NULL,
        error           TEXT,
        info            TEXT,
        catalogs        TEXT,
        updated_at      TEXT,
        game_count      INTEGER NOT NULL DEFAULT 0,
        last_synced_at  TEXT,
        last_checked_at TEXT,
        next_sync_at    TEXT,
        etag            TEXT,
        last_modified   TEXT,
        content_hash    TEXT,
        file_mtime      REAL,
        added_at        TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS entries (
        source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
        game_id   TEXT NOT NULL,
        position  INTEGER NOT NULL,
        title     TEXT,
        data      TEXT NOT NULL,
        PRIMARY KEY (source_id, game_id)
      );
      CREATE INDEX IF NOT EXISTS entries_game ON entries(game_id);
      PRAGMA user_version = ${SCHEMA_VERSION};
    `)
  }

  close() {
    this.db.close()
  }

  sources(): SourceRow[] {
    return (this.db.prepare('SELECT * FROM sources ORDER BY added_at, id').all() as Row[]).map(toSource)
  }

  source(id: string): SourceRow | undefined {
    const r = this.db.prepare('SELECT * FROM sources WHERE id = ?').get(id) as Row | undefined
    return r ? toSource(r) : undefined
  }

  /** Inserts or replaces a source (its entries are kept). */
  saveSource(s: SourceRow) {
    this.db
      .prepare(
        `INSERT INTO sources (id, url, kind, name, icon, enabled, status, error, info, catalogs, updated_at, game_count, last_synced_at,
           last_checked_at, next_sync_at, etag, last_modified, content_hash, file_mtime, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET url = excluded.url, kind = excluded.kind, name = excluded.name, icon = excluded.icon,
           enabled = excluded.enabled, status = excluded.status, error = excluded.error, info = excluded.info, catalogs = excluded.catalogs,
           updated_at = excluded.updated_at, game_count = excluded.game_count, last_synced_at = excluded.last_synced_at,
           last_checked_at = excluded.last_checked_at, next_sync_at = excluded.next_sync_at, etag = excluded.etag,
           last_modified = excluded.last_modified, content_hash = excluded.content_hash, file_mtime = excluded.file_mtime`
      )
      .run(
        s.id,
        s.url,
        s.kind,
        s.name,
        s.icon ?? null,
        s.enabled ? 1 : 0,
        s.status,
        s.error ?? null,
        s.info ? JSON.stringify(s.info) : null,
        s.catalogs?.length ? JSON.stringify(s.catalogs) : null,
        s.updatedAt ?? null,
        s.gameCount,
        s.lastSyncedAt ?? null,
        s.lastCheckedAt ?? null,
        s.nextSyncAt ?? null,
        s.etag ?? null,
        s.lastModified ?? null,
        s.contentHash ?? null,
        s.fileMtime ?? null,
        s.addedAt
      )
  }

  removeSource(id: string) {
    this.db.prepare('DELETE FROM sources WHERE id = ?').run(id)
  }

  /** Replaces all games of a source in one transaction. */
  replaceEntries(sourceId: string, entries: CatalogEntry[]) {
    const insert = this.db.prepare('INSERT INTO entries (source_id, game_id, position, title, data) VALUES (?, ?, ?, ?, ?)')
    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM entries WHERE source_id = ?').run(sourceId)
      entries.forEach((e, i) => insert.run(sourceId, e.id, i, e.title ?? null, JSON.stringify(e)))
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  entries(sourceId: string): CatalogEntry[] {
    return (this.db.prepare('SELECT data FROM entries WHERE source_id = ? ORDER BY position').all(sourceId) as { data: string }[]).map(
      (r) => JSON.parse(r.data) as CatalogEntry
    )
  }

  entry(sourceId: string, gameId: string): CatalogEntry | undefined {
    const r = this.db.prepare('SELECT data FROM entries WHERE source_id = ? AND game_id = ?').get(sourceId, gameId) as { data: string } | undefined
    return r ? (JSON.parse(r.data) as CatalogEntry) : undefined
  }

  /** Every entry of every enabled source, in source order: for matching imported games. */
  allEntries(): { catalogId: string; entry: CatalogEntry }[] {
    return (
      this.db
        .prepare('SELECT e.source_id, e.data FROM entries e JOIN sources s ON s.id = e.source_id WHERE s.enabled = 1 ORDER BY s.added_at, s.id, e.position')
        .all() as { source_id: string; data: string }[]
    ).map((r) => ({ catalogId: r.source_id, entry: JSON.parse(r.data) as CatalogEntry }))
  }
}

function toSource(r: Row): SourceRow {
  const opt = <T>(v: unknown) => (v === null || v === undefined ? undefined : (v as T))
  const s: SourceRow = {
    id: r.id as string,
    url: r.url as string,
    kind: r.kind as SourceRow['kind'],
    name: r.name as string,
    icon: opt(r.icon),
    enabled: !!r.enabled,
    status: r.status as SourceRow['status'],
    error: opt(r.error),
    info: r.info ? (JSON.parse(r.info as string) as CatalogInfo) : undefined,
    catalogs: r.catalogs ? (JSON.parse(r.catalogs as string) as CatalogRef[]) : undefined,
    updatedAt: opt(r.updated_at),
    gameCount: Number(r.game_count),
    lastSyncedAt: opt(r.last_synced_at),
    lastCheckedAt: opt(r.last_checked_at),
    nextSyncAt: opt(r.next_sync_at),
    etag: opt(r.etag),
    lastModified: opt(r.last_modified),
    contentHash: opt(r.content_hash),
    fileMtime: opt(r.file_mtime),
    addedAt: r.added_at as string
  }
  for (const k of Object.keys(s) as (keyof SourceRow)[]) if (s[k] === undefined) delete s[k]
  return s
}
