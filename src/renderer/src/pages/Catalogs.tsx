import { BookOpen, Check, Compass, ExternalLink, FileText, Globe, Heart, Link2, Loader2, Mail, MessageCircle, Plus, RefreshCw, Rss, Scale, Send, Server, Trash2, User } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { summarizeSecurity } from '../../../shared/security'
import type { Catalog, CatalogInfo, CatalogLink, CatalogSource } from '../../../shared/types'
import { SecurityBadge } from '../components/SecurityBadge'
import { api, DEMO_CATALOG_URL, errorText } from '../api'
import { relativeTime } from '../format'
import { useStore } from '../store'
import { t } from '../i18n'

export function Catalogs({ selected }: { selected?: string }) {
  const { games, navigate, toast } = useStore()
  const [sources, setSources] = useState<CatalogSource[] | null>(null)
  const [active, setActive] = useState<string | undefined>(selected)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [pending, setPending] = useState<Set<string>>(new Set())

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
                  <div key={e.id} className="poster-card" onClick={() => has && navigate({ page: 'game', id: e.id })}>
                    <div className="poster">
                      {e.poster && <img src={e.poster} alt="" loading="lazy" />}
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
        </>
      )}
    </div>
  )
}

/** What the catalog says about itself: icon, description, links, maintainer and license. */
function CatalogHeader({ info, source }: { info: CatalogInfo; source: CatalogSource }) {
  const links: CatalogLink[] = [...(info.homepage ? [{ title: t('Catalog website'), url: info.homepage, kind: 'website' }] : []), ...(info.links ?? [])]
  return (
    <div className="catalog-head">
      {info.icon && <img className="catalog-icon" src={info.icon} alt="" />}
      <div className="catalog-head-main">
        <h2>{info.name}</h2>
        {info.description && <div className="muted small">{info.description}</div>}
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
          {source.nextSyncAt && source.status !== 'syncing' && (
            <span className="catalog-meta" title={new Date(source.nextSyncAt).toLocaleString()}>
              <RefreshCw size={12} /> {source.kind === 'file' ? t('re-read when the file changes') : t('next update {when}', { when: relativeTime(source.nextSyncAt) })}
            </span>
          )}
        </div>
      </div>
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
