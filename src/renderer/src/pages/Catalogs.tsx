import { Check, Link2, Plus, RefreshCw, Server, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Catalog, CatalogSource } from '../../../shared/types'
import { api } from '../api'
import { relativeTime } from '../format'
import { useStore } from '../store'

export function Catalogs({ selected }: { selected?: string }) {
  const { games, navigate, toast } = useStore()
  const [sources, setSources] = useState<CatalogSource[]>([])
  const [active, setActive] = useState<string | undefined>(selected)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    api.listCatalogs().then((s) => {
      setSources(s)
      setActive((a) => a ?? s[0]?.id)
    })
  }, [])
  useEffect(() => {
    if (active) api.getCatalog(active).then(setCatalog)
  }, [active])

  const inLibrary = new Set(games.map((g) => g.manifest.id))

  return (
    <div className="page-pad">
      <div className="page-head">
        <h1>Каталоги</h1>
      </div>
      <p className="muted lead">
        Каталог — это JSON-файл по ссылке со списком игр. Каждая игра описана манифестом на GitHub или вашем файловом сервере.
      </p>

      <form
        className="add-catalog"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!url.trim()) return
          setAdding(true)
          const src = await api.addCatalog(url.trim())
          setSources((s) => [...s, src])
          setUrl('')
          setAdding(false)
          toast(`Каталог «${src.name}» подключён`)
        }}
      >
        <Link2 size={16} />
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/catalog.json" />
        <button className="btn primary sm" disabled={adding || !url.trim()}>
          <Plus size={15} /> {adding ? 'Подключаем…' : 'Подключить'}
        </button>
      </form>

      <div className="catalog-sources">
        {sources.map((s) => (
          <button key={s.id} className={`source ${active === s.id ? 'active' : ''}`} onClick={() => setActive(s.id)}>
            <div className="source-icon">{s.url.startsWith('https://raw.githubusercontent') ? <GitHubMark /> : <Server size={18} />}</div>
            <div className="source-main">
              <div className="source-name">{s.name}</div>
              <div className="source-sub">
                {s.gameCount} игр · обновлён {relativeTime(s.lastSyncedAt)}
              </div>
            </div>
            <span className={`dot ${s.status}`} />
          </button>
        ))}
      </div>

      {catalog && (
        <>
          <div className="section-head">
            <div>
              <h2>{catalog.name}</h2>
              <div className="muted small">{catalog.description}</div>
            </div>
            <div className="row-gap">
              <button className="btn sm" onClick={() => toast('Каталог обновлён')}>
                <RefreshCw size={14} /> Обновить
              </button>
              <button
                className="btn sm danger-ghost"
                onClick={async () => {
                  await api.removeCatalog(catalog.id)
                  const s = await api.listCatalogs()
                  setSources(s)
                  setActive(s[0]?.id)
                  setCatalog(null)
                }}
              >
                <Trash2 size={14} /> Отключить
              </button>
            </div>
          </div>
          {catalog.games.length === 0 ? (
            <div className="empty small">В каталоге пока нет игр.</div>
          ) : (
            <div className="grid">
              {catalog.games.map((e) => {
                const has = inLibrary.has(e.id)
                return (
                  <div key={e.id} className="poster-card" onClick={() => has && navigate({ page: 'game', id: e.id })}>
                    <div className="poster">
                      <img src={e.poster} alt="" loading="lazy" />
                    </div>
                    <div className="card-title">{e.title}</div>
                    <div className="card-foot">
                      <span className="card-sub">{e.genres?.join(' · ')}</span>
                      {has ? (
                        <span className="badge ok">
                          <Check size={12} /> В библиотеке
                        </span>
                      ) : (
                        <button
                          className="btn xs primary"
                          onClick={async (ev) => {
                            ev.stopPropagation()
                            await api.addFromCatalog(catalog.id, e.id)
                            toast(`«${e.title}» добавлена в библиотеку`)
                          }}
                        >
                          <Plus size={13} /> Добавить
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

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" width="18" height="18" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}
