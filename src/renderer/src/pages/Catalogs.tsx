import { BookOpen, Check, Compass, ExternalLink, FileText, Globe, Heart, Link2, Loader2, Mail, MessageCircle, Plus, RefreshCw, Rss, Scale, Search, Send, Server, Trash2, User, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { summarizeSecurity } from '../../../shared/security'
import { localizedTitle } from '../../../shared/locales'
import type { Catalog, CatalogEntry, CatalogInfo, CatalogLink, CatalogPreview, CatalogRef, CatalogSource } from '../../../shared/types'
import { CatalogGameModal } from '../components/CatalogGameModal'
import { Cover } from '../components/Cover'
import { SecurityBadge } from '../components/SecurityBadge'
import { Modal, Segmented } from '../components/ui'
import { api, DEMO_CATALOG_URL, errorText } from '../api'
import { dateTime, relativeTime } from '../format'
import { useStore } from '../store'
import { language, t } from '../i18n'
import { genreList } from '../genres'

type Tab = 'games' | 'sources'

/** A game as listed on the Games tab: the first catalog that lists it, plus every catalog that does. */
interface ListedGame {
  entry: CatalogEntry
  catalogId: string
  catalogIds: string[]
}

/**
 * Catalogs page. "Games" shows the games of all connected catalogs as one list (a game listed by several
 * catalogs shows once); "Sources" manages the connected catalogs: counts, last update, refresh and removal.
 */
export function Catalogs({ selected }: { selected?: string }) {
  const { games, toast } = useStore()
  const [tab, setTab] = useState<Tab>('games')
  const [sources, setSources] = useState<CatalogSource[] | null>(null)
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({})
  const [filter, setFilter] = useState<string | undefined>(selected)
  const [query, setQuery] = useState('')
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState<Set<string>>(new Set())
  const [removing, setRemoving] = useState<CatalogSource | null>(null)
  const [pending, setPending] = useState<Set<string>>(new Set())
  const [preview, setPreview] = useState<CatalogRef | null>(null)
  const [gamePreview, setGamePreview] = useState<ListedGame | null>(null)
  const closeGamePreview = useCallback(() => setGamePreview(null), [])
  const closePreview = useCallback(() => setPreview(null), [])

  const reload = useCallback(async () => {
    const s = await api.listCatalogs()
    setSources(s)
    setFilter((f) => (f && s.some((c) => c.id === f) ? f : undefined))
  }, [])

  useEffect(() => {
    reload()
    return api.onEvent((e) => e.type === 'catalogs-changed' && reload())
  }, [reload])

  // Re-read a catalog's games only when it was synced again, not on every status change.
  const syncKey = (sources ?? []).map((s) => `${s.id}@${s.lastSyncedAt ?? ''}`).join('|')
  useEffect(() => {
    let live = true
    const ids = syncKey ? syncKey.split('|').map((k) => k.split('@')[0]) : []
    Promise.all(ids.map((id) => api.getCatalog(id).then((c) => [id, c] as const))).then((list) => {
      if (!live) return
      const next: Record<string, Catalog> = {}
      for (const [id, c] of list) if (c) next[id] = c
      setCatalogs(next)
    })
    return () => {
      live = false
    }
  }, [syncKey])

  const inLibrary = new Set(games.map((g) => g.manifest.id))

  const listed = useMemo(() => {
    const byId = new Map<string, ListedGame>()
    for (const s of sources ?? []) {
      for (const e of catalogs[s.id]?.games ?? []) {
        const known = byId.get(e.id)
        if (known) known.catalogIds.push(s.id)
        // The title in the UI language, where the catalog or the game has one.
        else byId.set(e.id, { entry: { ...e, title: localizedTitle(e, language()) }, catalogId: s.id, catalogIds: [s.id] })
      }
    }
    return [...byId.values()]
  }, [sources, catalogs])

  const q = query.trim().toLowerCase()
  const shown = listed
    .filter((g) => !filter || g.catalogIds.includes(filter))
    .filter((g) => !q || [g.entry.title ?? g.entry.id, ...(g.entry.genres ?? []), genreList(g.entry.genres)].some((s) => s.toLowerCase().includes(q)))
    .sort((a, b) => (a.entry.title ?? a.entry.id).localeCompare(b.entry.title ?? b.entry.id))

  // Catalogs that the connected ones recommend, each once.
  const recommended = useMemo(() => {
    const byUrl = new Map<string, CatalogRef>()
    for (const s of sources ?? []) for (const r of catalogs[s.id]?.catalogs ?? []) if (!byUrl.has(r.url)) byUrl.set(r.url, r)
    return [...byUrl.values()]
  }, [sources, catalogs])

  const sourceName = (id: string) => sources?.find((s) => s.id === id)?.name ?? id

  const openCatalogGames = (id: string) => {
    setFilter(id)
    setTab('games')
  }

  const connect = async (link: string) => {
    setAdding(true)
    setAddError(null)
    try {
      const src = await api.addCatalog(link)
      await reload()
      setUrl('')
      toast(t('Catalog «{name}» connected', { name: src.name }))
    } catch (e) {
      setAddError(errorText(e))
    } finally {
      setAdding(false)
    }
  }

  const refresh = async (s: CatalogSource) => {
    setRefreshing((r) => new Set(r).add(s.id))
    try {
      const src = await api.syncCatalog(s.id)
      toast(src.status === 'ok' ? t('Catalog «{name}» updated', { name: src.name }) : t('Could not update: {error}', { error: src.error ?? '' }))
    } catch (e) {
      toast(t('Could not update: {error}', { error: errorText(e) }))
    } finally {
      setRefreshing((r) => {
        const n = new Set(r)
        n.delete(s.id)
        return n
      })
      await reload()
    }
  }

  const remove = async (s: CatalogSource) => {
    setRemoving(null)
    try {
      await api.removeCatalog(s.id)
      toast(t('Catalog «{name}» removed', { name: s.name }))
    } catch (e) {
      toast(errorText(e))
    }
    await reload()
  }

  const addGame = async (catalogId: string, id: string, title?: string) => {
    setPending((p) => new Set(p).add(id))
    try {
      await api.addFromCatalog(catalogId, id)
      toast(t('«{title}» added to the library', { title: title ?? id }))
    } catch (e) {
      toast(t('Could not add «{title}»: {error}', { title: title ?? id, error: errorText(e) }))
    } finally {
      setPending((p) => {
        const n = new Set(p)
        n.delete(id)
        return n
      })
    }
  }

  const empty = sources && sources.length === 0

  return (
    <div className="page-pad">
      <div className="page-head">
        <h1>{t('Catalogs')}</h1>
      </div>
      <div className="toolbar">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'games', label: `${t('Games#catalogs')} · ${listed.length}` },
            { value: 'sources', label: `${t('Sources#catalogs')} · ${sources?.length ?? 0}` }
          ]}
        />
        <div className="toolbar-spacer" />
        {tab === 'games' && !empty && (
          <label className="catalog-search">
            <Search size={15} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Find a game')} />
            {query && (
              <button className="icon-btn ghost xs" onClick={() => setQuery('')} aria-label={t('Clear')}>
                <X size={14} />
              </button>
            )}
          </label>
        )}
      </div>

      {empty && (
        <div className="empty catalogs-empty">
          <Compass size={28} />
          <h2>{t('No catalogs yet')}</h2>
          <p className="muted">{t('Paste a link to a catalog.json on the Sources tab, or connect the demo catalog to see how it all works.')}</p>
          <div className="row-gap">
            <button className="btn primary" disabled={adding} onClick={() => connect(DEMO_CATALOG_URL)}>
              {adding ? <Loader2 size={16} className="spin" /> : <Plus size={16} />} {t('Connect the demo catalog')}
            </button>
            {tab === 'games' && (
              <button className="btn" onClick={() => setTab('sources')}>
                <Link2 size={16} /> {t('Add a catalog')}
              </button>
            )}
          </div>
        </div>
      )}

      {tab === 'games' && !empty && sources && (
        <>
          {sources.length > 1 && (
            <div className="chips">
              <button className={`chip ${!filter ? 'active' : ''}`} onClick={() => setFilter(undefined)}>
                {t('All catalogs')}
              </button>
              {sources.map((s) => (
                <button key={s.id} className={`chip ${filter === s.id ? 'active' : ''}`} onClick={() => setFilter(filter === s.id ? undefined : s.id)}>
                  {s.name} · {s.gameCount}
                </button>
              ))}
            </div>
          )}
          {shown.length === 0 ? (
            <div className="empty small">{q ? t('Nothing found.') : t('No games in the catalogs yet.')}</div>
          ) : (
            <div className="grid">
              {shown.map((g) => {
                const e = g.entry
                const has = inLibrary.has(e.id)
                const busy = pending.has(e.id)
                return (
                  <div key={e.id} className="poster-card" tabIndex={0} onClick={() => setGamePreview(g)} onKeyDown={(ev) => ev.key === 'Enter' && setGamePreview(g)}>
                    <div className="poster">
                      <Cover src={e.poster} title={e.title ?? e.id} />
                      <div className="poster-security">
                        <SecurityBadge summary={summarizeSecurity(e.security, e.buildHashes)} />
                      </div>
                    </div>
                    <div className="card-title">{e.title ?? e.id}</div>
                    <div className="card-foot">
                      <span className="card-sub" title={g.catalogIds.map(sourceName).join(', ')}>
                        {sources.length > 1 && !filter ? sourceName(g.catalogId) + (g.catalogIds.length > 1 ? ` +${g.catalogIds.length - 1}` : '') : genreList(e.genres)}
                      </span>
                      {has ? (
                        <span className="badge ok">
                          <Check size={12} /> {t('In library')}
                        </span>
                      ) : (
                        <button
                          className="btn xs primary"
                          disabled={busy}
                          onClick={(ev) => {
                            ev.stopPropagation()
                            addGame(g.catalogId, e.id, e.title)
                          }}
                        >
                          {busy ? <Loader2 size={13} className="spin" /> : <Plus size={13} />} {t('Add')}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {tab === 'sources' && (
        <>
          <p className="muted lead">
            {t('A catalog is a file at a URL or on this computer that lists games. A game is described right in the catalog, by a manifest, or by a game folder on GitHub or your own file server.')}
          </p>
          <form
            className="add-catalog"
            onSubmit={(e) => {
              e.preventDefault()
              if (url.trim()) connect(url.trim())
            }}
          >
            <Link2 size={16} />
            <input
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                setAddError(null)
              }}
              placeholder="https://example.com/catalog.json"
            />
            <button className="btn primary sm" disabled={adding || !url.trim()}>
              {adding ? <Loader2 size={15} className="spin" /> : <Plus size={15} />} {adding ? t('Connecting…') : t('Connect')}
            </button>
            <button
              type="button"
              className="btn sm"
              disabled={adding}
              title={t('Connect a catalog file from this computer. It is re-read when the file changes.')}
              onClick={async () => {
                const file = await api.pickFile(t('Choose a catalog file'), ['json', 'yaml', 'yml', 'toml'])
                if (file) connect(file)
              }}
            >
              <FileText size={15} /> {t('Choose file…')}
            </button>
          </form>
          {addError && <div className="form-error">{t('Could not connect the catalog: {error}', { error: addError })}</div>}

          {!!sources?.length && (
            <div className="source-list">
              {sources.map((s) => (
                <SourceRow
                  key={s.id}
                  source={s}
                  info={catalogs[s.id]?.info}
                  refreshing={refreshing.has(s.id) || s.status === 'syncing'}
                  onOpen={() => openCatalogGames(s.id)}
                  onRefresh={() => refresh(s)}
                  onRemove={() => setRemoving(s)}
                />
              ))}
            </div>
          )}

          {recommended.length > 0 && (
            <>
              <h3 className="section-title">{t('Other catalogs')}</h3>
              <div className="catalog-cards">
                {recommended.map((r) => {
                  const connected = sources?.find((s) => s.url === r.url)
                  return (
                    <CatalogCard
                      key={r.url}
                      catalogRef={r}
                      connected={!!connected}
                      busy={adding}
                      onOpen={() => setPreview(r)}
                      onAdd={() => (connected ? openCatalogGames(connected.id) : connect(r.url))}
                    />
                  )
                })}
              </div>
            </>
          )}
        </>
      )}

      {gamePreview && <CatalogGameModal catalogId={gamePreview.catalogId} entry={gamePreview.entry} onClose={closeGamePreview} />}
      {preview && (
        <CatalogPreviewModal
          catalogRef={preview}
          sources={sources ?? []}
          onClose={closePreview}
          onConnect={async (link) => {
            await connect(link)
            setPreview(null)
          }}
          onOpenConnected={(id) => {
            openCatalogGames(id)
            setPreview(null)
          }}
        />
      )}
      {removing && (
        <Modal
          title={t('Remove the catalog «{name}»?', { name: removing.name })}
          onClose={() => setRemoving(null)}
          actions={
            <>
              <button className="btn" onClick={() => setRemoving(null)}>
                {t('Cancel')}
              </button>
              <button className="btn danger" onClick={() => remove(removing)}>
                <Trash2 size={15} /> {t('Remove')}
              </button>
            </>
          }
        >
          <p className="muted">{t('Its games disappear from the Games tab. Games you already added stay in the library.')}</p>
        </Modal>
      )}
    </div>
  )
}

/** One connected catalog on the Sources tab: what it is, how many games, when it was updated, and actions. */
function SourceRow({
  source: s,
  info,
  refreshing,
  onOpen,
  onRefresh,
  onRemove
}: {
  source: CatalogSource
  info?: CatalogInfo
  refreshing: boolean
  onOpen(): void
  onRefresh(): void
  onRemove(): void
}) {
  return (
    <div className={`source-row ${s.status}`}>
      <div className="source-icon">
        {s.icon ? (
          <img src={s.icon} alt="" />
        ) : s.kind === 'file' ? (
          <FileText size={18} />
        ) : s.url.startsWith('https://raw.githubusercontent') ? (
          <GitHubMark />
        ) : (
          <Server size={18} />
        )}
      </div>
      <div className="source-main">
        <div className="source-name">
          {s.name}
          {s.kind === 'file' && <span className="badge">{t('local file')}</span>}
        </div>
        {info?.description && <div className="source-desc">{info.description}</div>}
        <div className="source-url" title={s.url}>
          {s.url}
        </div>
        {info && <CatalogLinks info={info} />}
        {s.status === 'error' && <div className="form-error small">{t('Could not update: {error}', { error: s.error ?? '' })}</div>}
      </div>
      <button className="source-stat link-stat" onClick={onOpen} title={t('Show its games')}>
        <div className="stat-value">{t('{count} games', { count: s.gameCount })}</div>
        <div className="stat-label">{t('show in Games')}</div>
      </button>
      <div className="source-stat" title={s.lastSyncedAt ? dateTime(s.lastSyncedAt) : undefined}>
        <div className="stat-value">
          <span className={`dot ${refreshing ? 'syncing' : s.status}`} /> {refreshing ? t('updating…') : s.lastSyncedAt ? relativeTime(s.lastSyncedAt) : t('never')}
        </div>
        <div className="stat-label">
          {s.kind === 'file' ? t('re-read when the file changes') : s.nextSyncAt ? t('next update {when}', { when: relativeTime(s.nextSyncAt) }) : t('last update')}
        </div>
      </div>
      <div className="source-actions">
        <button className="btn sm" disabled={refreshing} onClick={onRefresh}>
          <RefreshCw size={14} className={refreshing ? 'spin' : ''} /> {t('Refresh now')}
        </button>
        <button className="icon-btn ghost danger" title={t('Remove')} aria-label={t('Remove')} onClick={onRemove}>
          <Trash2 size={16} />
        </button>
      </div>
    </div>
  )
}

/** A catalog that another catalog links to: cover, name, description and an Add button. */
function CatalogCard({
  catalogRef: r,
  connected,
  busy,
  onOpen,
  onAdd
}: {
  catalogRef: CatalogRef
  connected: boolean
  busy: boolean
  onOpen(): void
  onAdd(): void
}) {
  return (
    <div className="catalog-card" role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <div className="catalog-card-cover">
        {r.poster ? <img src={r.poster} alt="" loading="lazy" /> : <div className="catalog-card-fallback">{r.icon ? <img src={r.icon} alt="" /> : <Compass size={28} />}</div>}
      </div>
      <div className="catalog-card-body">
        <div className="catalog-card-title">
          {r.icon && r.poster && <img className="catalog-card-icon" src={r.icon} alt="" />}
          <span>{r.name}</span>
        </div>
        {r.description && <div className="catalog-card-desc">{r.description}</div>}
        <div className="catalog-card-foot">
          <span className="card-sub">{hostOf(r.url)}</span>
          {connected ? (
            <span className="badge ok">
              <Check size={12} /> {t('Connected')}
            </span>
          ) : (
            <button
              className="btn xs primary"
              disabled={busy}
              onClick={(ev) => {
                ev.stopPropagation()
                onAdd()
              }}
            >
              <Plus size={13} /> {t('Add')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function hostOf(url: string): string {
  try {
    const u = new URL(url)
    return u.protocol === 'file:' ? t('local file') : u.host
  } catch {
    return url
  }
}

/**
 * A look at a catalog before connecting it: banner, cover, what it says about itself, its first games.
 * With `onOpenGame` (a catalog opened by a link), its games can be opened and added one by one
 * without connecting the catalog.
 */
export function CatalogPreviewModal({
  catalogRef,
  sources,
  initial,
  onClose,
  onConnect,
  onOpenConnected,
  onOpenGame
}: {
  catalogRef: CatalogRef
  sources: CatalogSource[]
  /** The preview when it was already read. */
  initial?: CatalogPreview
  onClose(): void
  onConnect(url: string): Promise<void>
  onOpenConnected(id: string): void
  onOpenGame?(entry: CatalogEntry, catalogUrl: string): void
}) {
  const [data, setData] = useState<CatalogPreview | null>(initial ?? null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { games: library } = useStore()

  useEffect(() => {
    let live = true
    if (!initial)
      api.previewCatalog(catalogRef.url).then(
        (p) => live && setData(p),
        (e) => live && setError(errorText(e))
      )
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      live = false
      window.removeEventListener('keydown', onKey)
    }
  }, [catalogRef.url, initial, onClose])

  const info = data?.catalog.info
  const poster = info?.poster ?? catalogRef.poster
  const banner = info?.banner ?? poster
  const connected = sources.find((s) => s.url === (data?.url ?? catalogRef.url))
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="catalog-preview" role="dialog" aria-label={info?.name ?? catalogRef.name} onMouseDown={(e) => e.stopPropagation()}>
        <div className="catalog-preview-hero">
          {banner && <img className="catalog-preview-banner" src={banner} alt="" />}
          <div className="catalog-preview-shade" />
          <button className="icon-btn glass catalog-preview-close" onClick={onClose} aria-label={t('Close')}>
            <X size={18} />
          </button>
          <div className="catalog-preview-head">
            <div className="catalog-preview-poster">
              {poster ? <img src={poster} alt="" /> : (info?.icon ?? catalogRef.icon) ? <img src={info?.icon ?? catalogRef.icon} alt="" /> : <Compass size={36} />}
            </div>
            <div className="catalog-preview-info">
              <div className="eyebrow">{t('Catalog')}</div>
              <h2>{info?.name ?? catalogRef.name}</h2>
              <p>{info?.description ?? catalogRef.description}</p>
              <div className="row-gap">
                {connected ? (
                  <button className="btn primary sm" onClick={() => onOpenConnected(connected.id)}>
                    <Check size={15} /> {t('Connected: open')}
                  </button>
                ) : (
                  <button
                    className="btn primary sm"
                    disabled={busy || !!error}
                    onClick={async () => {
                      setBusy(true)
                      try {
                        await onConnect(data?.url ?? catalogRef.url)
                      } finally {
                        setBusy(false)
                      }
                    }}
                  >
                    {busy ? <Loader2 size={15} className="spin" /> : <Plus size={15} />} {t('Add catalog')}
                  </button>
                )}
                {data && <span className="catalog-preview-count">{t('{count} games', { count: data.gameCount })}</span>}
              </div>
            </div>
          </div>
        </div>
        <div className="catalog-preview-body">
          {info && <CatalogLinks info={info} />}
          {error ? (
            <div className="form-error">{t('Could not open the catalog: {error}', { error })}</div>
          ) : !data ? (
            <div className="empty small">
              <Loader2 size={18} className="spin" /> {t('Loading…')}
            </div>
          ) : data.catalog.games.length === 0 ? (
            <div className="empty small">{t('No games in this catalog yet.')}</div>
          ) : (
            <div className="catalog-preview-games">
              {data.catalog.games.map((g) => {
                const body = (
                  <>
                    <div className="mini-poster">
                      <Cover src={g.poster} title={g.title ?? g.id} />
                      <div className="poster-security">
                        <SecurityBadge summary={summarizeSecurity(g.security, g.buildHashes)} />
                      </div>
                      {onOpenGame && library.some((x) => x.manifest.id === g.id) && (
                        <span className="mini-badge">
                          <Check size={12} /> {t('In library')}
                        </span>
                      )}
                    </div>
                    <div className="mini-title">{localizedTitle(g, language())}</div>
                    <div className="card-sub">{genreList(g.genres)}</div>
                  </>
                )
                return onOpenGame ? (
                  <button key={g.id} className="mini-game clickable" onClick={() => onOpenGame(g, data.url)} title={t('Open the game to add it without the catalog')}>
                    {body}
                  </button>
                ) : (
                  <div key={g.id} className="mini-game">
                    {body}
                  </div>
                )
              })}
            </div>
          )}
          {data && data.gameCount > data.catalog.games.length && (
            <div className="muted small">{t('and {count} more after connecting', { count: data.gameCount - data.catalog.games.length })}</div>
          )}
          {onOpenGame && data && data.catalog.games.length > 0 && (
            <div className="muted small">{t('Connect the catalog to get all its games and their updates, or click a game to add just that one.')}</div>
          )}
        </div>
      </div>
    </div>
  )
}

function CatalogLinks({ info }: { info: CatalogInfo }) {
  const links: CatalogLink[] = [...(info.homepage ? [{ title: t('Catalog website'), url: info.homepage, kind: 'website' }] : []), ...(info.links ?? [])]
  return (
    <div className="catalog-links">
      {links.map((l) => (
        <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="catalog-link">
          <LinkIcon kind={l.kind} /> {l.title}
        </a>
      ))}
      {info.maintainer && (
        <span className="catalog-meta" title={t('Maintainer')}>
          <User size={13} />
          {info.maintainer.url ? (
            <a href={info.maintainer.url} target="_blank" rel="noreferrer">
              {info.maintainer.name}
            </a>
          ) : (
            info.maintainer.name
          )}
          {info.maintainer.email && (
            <a href={`mailto:${info.maintainer.email}`} title={info.maintainer.email}>
              <Mail size={13} />
            </a>
          )}
        </span>
      )}
      {info.license && (
        <span className="catalog-meta" title={t('License')}>
          <Scale size={13} /> {info.license}
        </span>
      )}
    </div>
  )
}

function LinkIcon({ kind }: { kind?: string }) {
  switch (kind) {
    case 'github':
      return <GitHubMark size={13} />
    case 'discord':
    case 'chat':
      return <MessageCircle size={13} />
    case 'telegram':
      return <Send size={13} />
    case 'donate':
      return <Heart size={13} />
    case 'rss':
      return <Rss size={13} />
    case 'docs':
      return <BookOpen size={13} />
    case 'website':
      return <Globe size={13} />
    default:
      return <ExternalLink size={13} />
  }
}

export function GitHubMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}
