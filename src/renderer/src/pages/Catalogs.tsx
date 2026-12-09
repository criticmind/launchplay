import { BookOpen, Check, Compass, ExternalLink, FileText, Globe, Heart, Link2, Loader2, Mail, MessageCircle, Plus, RefreshCw, Rss, Scale, Send, Server, Trash2, User, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { summarizeSecurity } from '../../../shared/security'
import type { Catalog, CatalogEntry, CatalogInfo, CatalogLink, CatalogPreview, CatalogRef, CatalogSource } from '../../../shared/types'
import { CatalogGameModal } from '../components/CatalogGameModal'
import { Cover } from '../components/Cover'
import { SecurityBadge } from '../components/SecurityBadge'
import { api, DEMO_CATALOG_URL, errorText } from '../api'
import { relativeTime } from '../format'
import { useStore } from '../store'
import { t } from '../i18n'

export function Catalogs({ selected }: { selected?: string }) {
  const { games, toast } = useStore()
  const [sources, setSources] = useState<CatalogSource[] | null>(null)
  const [active, setActive] = useState<string | undefined>(selected)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [pending, setPending] = useState<Set<string>>(new Set())
  const [preview, setPreview] = useState<CatalogRef | null>(null)
  const [gamePreview, setGamePreview] = useState<CatalogEntry | null>(null)
  const closeGamePreview = useCallback(() => setGamePreview(null), [])
  const closePreview = useCallback(() => setPreview(null), [])

  const reload = useCallback(async () => {
    const s = await api.listCatalogs()
    setSources(s)
    setActive((a) => (a && s.some((c) => c.id === a) ? a : s[0]?.id))
  }, [])

  useEffect(() => {
    reload()
    return api.onEvent((e) => e.type === 'catalogs-changed' && reload())
  }, [reload])

  const activeSource = sources?.find((s) => s.id === active)
  useEffect(() => {
    if (active) api.getCatalog(active).then(setCatalog)
    else setCatalog(null)
  }, [active, activeSource?.lastSyncedAt])

  const inLibrary = new Set(games.map((g) => g.manifest.id))

  const connect = async (link: string) => {
    setAdding(true)
    setAddError(null)
    try {
      const src = await api.addCatalog(link)
      await reload()
      setActive(src.id)
      setUrl('')
      toast(t('Catalog «{name}» connected', { name: src.name }))
    } catch (e) {
      setAddError(errorText(e))
    } finally {
      setAdding(false)
    }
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

  return (
    <div className="page-pad">
      <div className="page-head">
        <h1>{t('Catalogs')}</h1>
      </div>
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

      {sources && sources.length === 0 && (
        <div className="empty catalogs-empty">
          <Compass size={28} />
          <h2>{t('No catalogs yet')}</h2>
          <p className="muted">{t('Paste a link to a catalog.json above, or connect the demo catalog to see how it all works.')}</p>
          <button className="btn primary" disabled={adding} onClick={() => connect(DEMO_CATALOG_URL)}>
            <Plus size={16} /> {t('Connect the demo catalog')}
          </button>
        </div>
      )}

      {sources && sources.length > 0 && (
        <div className="catalog-sources">
          {sources.map((s) => (
            <button key={s.id} className={`source ${active === s.id ? 'active' : ''}`} onClick={() => setActive(s.id)}>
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
                <div className="source-name">{s.name}</div>
                <div className="source-sub" title={s.error}>
                  {s.status === 'syncing'
                    ? t('updating…')
                    : s.status === 'error'
                      ? `${t('error')} · ${s.error ?? ''}`
                      : `${t('{count} games', { count: s.gameCount })} · ${s.kind === 'file' ? `${t('local file')} · ` : ''}${t('updated {when}', { when: relativeTime(s.lastSyncedAt) })}`}
                </div>
              </div>
              <span className={`dot ${s.status}`} />
            </button>
          ))}
        </div>
      )}

      {catalog && activeSource && (
        <>
          <div className="section-head">
            <CatalogHeader info={catalog.info} source={activeSource} />
            <div className="row-gap">
              <button
                className="btn sm"
                disabled={syncing || activeSource.status === 'syncing'}
                onClick={async () => {
                  setSyncing(true)
                  try {
                    const src = await api.syncCatalog(catalog.id)
                    toast(src.status === 'ok' ? t('Catalog «{name}» updated', { name: src.name }) : t('Could not update: {error}', { error: src.error ?? '' }))
                  } finally {
                    setSyncing(false)
                  }
                }}
              >
                <RefreshCw size={14} className={syncing ? 'spin' : ''} /> {t('Refresh')}
              </button>
              <button
                className="btn sm danger-ghost"
                onClick={async () => {
                  await api.removeCatalog(catalog.id)
                  setActive(undefined)
                  await reload()
                }}
              >
                <Trash2 size={14} /> {t('Disconnect')}
              </button>
            </div>
          </div>
          {catalog.games.length === 0 ? (
            <div className="empty small">{t('No games in this catalog yet.')}</div>
          ) : (
            <div className="grid">
              {catalog.games.map((e) => {
                const has = inLibrary.has(e.id)
                const busy = pending.has(e.id)
                return (
                  <div key={e.id} className="poster-card" tabIndex={0} onClick={() => setGamePreview(e)} onKeyDown={(ev) => ev.key === 'Enter' && setGamePreview(e)}>
                    <div className="poster">
                      <Cover src={e.poster} title={e.title ?? e.id} />
                      <div className="poster-security">
                        <SecurityBadge summary={summarizeSecurity(e.security, e.buildHashes)} />
                      </div>
                    </div>
                    <div className="card-title">{e.title}</div>
                    <div className="card-foot">
                      <span className="card-sub">{e.genres?.join(' · ')}</span>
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
                            addGame(catalog.id, e.id, e.title)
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
          {!!catalog.catalogs?.length && (
            <>
              <h3 className="section-title">{t('Other catalogs')}</h3>
              <div className="catalog-cards">
                {catalog.catalogs.map((r) => {
                  const connected = sources?.find((s) => s.url === r.url)
                  return (
                    <CatalogCard
                      key={r.url}
                      catalogRef={r}
                      connected={!!connected}
                      busy={adding}
                      onOpen={() => setPreview(r)}
                      onAdd={() => (connected ? setActive(connected.id) : connect(r.url))}
                    />
                  )
                })}
              </div>
            </>
          )}
        </>
      )}
      {gamePreview && catalog && <CatalogGameModal catalogId={catalog.id} entry={gamePreview} onClose={closeGamePreview} />}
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
            setActive(id)
            setPreview(null)
          }}
        />
      )}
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

/** A look at a catalog before connecting it: banner, cover, what it says about itself, its first games. */
function CatalogPreviewModal({
  catalogRef,
  sources,
  onClose,
  onConnect,
  onOpenConnected
}: {
  catalogRef: CatalogRef
  sources: CatalogSource[]
  onClose(): void
  onConnect(url: string): Promise<void>
  onOpenConnected(id: string): void
}) {
  const [data, setData] = useState<CatalogPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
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
  }, [catalogRef.url, onClose])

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
              {data.catalog.games.map((g) => (
                <div key={g.id} className="mini-game">
                  <div className="mini-poster">
                    <Cover src={g.poster} title={g.title ?? g.id} />
                    <div className="poster-security">
                      <SecurityBadge summary={summarizeSecurity(g.security, g.buildHashes)} />
                    </div>
                  </div>
                  <div className="mini-title">{g.title}</div>
                  <div className="card-sub">{g.genres?.join(' · ')}</div>
                </div>
              ))}
            </div>
          )}
          {data && data.gameCount > data.catalog.games.length && (
            <div className="muted small">{t('and {count} more after connecting', { count: data.gameCount - data.catalog.games.length })}</div>
          )}
        </div>
      </div>
    </div>
  )
}

/** What the catalog says about itself: icon, description, links, maintainer and license. */
function CatalogHeader({ info, source }: { info: CatalogInfo; source: CatalogSource }) {
  return (
    <div className="catalog-head">
      {info.icon && <img className="catalog-icon" src={info.icon} alt="" />}
      <div className="catalog-head-main">
        <h2>{info.name}</h2>
        {info.description && <div className="muted small">{info.description}</div>}
        <CatalogLinks info={info} source={source} />
      </div>
    </div>
  )
}

function CatalogLinks({ info, source }: { info: CatalogInfo; source?: CatalogSource }) {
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
      {source?.nextSyncAt && source.status !== 'syncing' && (
        <span className="catalog-meta" title={new Date(source.nextSyncAt).toLocaleString()}>
          <RefreshCw size={12} /> {source.kind === 'file' ? t('re-read when the file changes') : t('next update {when}', { when: relativeTime(source.nextSyncAt) })}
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

function GitHubMark({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}
