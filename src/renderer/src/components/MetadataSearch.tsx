import { AlertTriangle, Check, ImageOff, Loader2, Search, Settings2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { METADATA_PLUGIN_ID } from '../../../shared/builtin-plugins'
import { availableFields, type MetadataCandidate, type MetadataField, type MetadataSearchResult } from '../../../shared/metadata'
import { provides } from '../../../shared/plugins'
import { api, errorText } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'

/** Same result: same source and same id (or title, when the source gives no ids). */
export const sameCandidate = (a: MetadataCandidate | null | undefined, b: MetadataCandidate | null | undefined) =>
  Boolean(a && b && a.source.template === b.source.template && (a.id && b.id ? a.id === b.id : a.title === b.title))

/** Whether some metadata plugin can search now; otherwise why not. */
export function useMetadataReady(): { ready: boolean; pluginId?: string; reason?: string } {
  const { plugins } = useStore()
  const list = plugins.filter((p) => provides(p, 'metadata'))
  const ok = list.find((p) => p.enabled && p.status.state === 'ready')
  if (ok) return { ready: true, pluginId: ok.id }
  const p = list.find((x) => x.id === METADATA_PLUGIN_ID) ?? list[0]
  if (!p) return { ready: false }
  return { ready: false, pluginId: p.id, reason: p.enabled ? t('Add a source link to search for game details.') : t('The game details plugin is off.') }
}

/**
 * Search box plus a strip of results from the metadata sources. Used by the import dialog and
 * the game page. `auto` searches as soon as it appears (the query is the game title).
 */
export function MetadataSearch({
  initialQuery,
  gameName,
  gameId,
  auto,
  selected,
  onSelect,
  onSetup,
  preset
}: {
  initialQuery: string
  gameName?: string
  gameId?: string
  auto?: boolean
  selected: MetadataCandidate | null
  /** `query` is the search that found the result: it is stored to search again on refresh. */
  onSelect(c: MetadataCandidate | null, query: string): void
  /** Opens the plugin settings (the caller closes its dialog first). */
  onSetup(pluginId: string): void
  /** Show these results instead of searching (a refreshed result). */
  preset?: MetadataSearchResult
}) {
  const { ready, pluginId, reason } = useMetadataReady()
  const [query, setQuery] = useState(initialQuery)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<MetadataSearchResult | null>(preset ?? null)
  const seq = useRef(0)
  const searched = useRef(initialQuery)

  async function run(q = query) {
    if (!q.trim()) return
    const n = ++seq.current
    setBusy(true)
    setError(null)
    try {
      const r = await api.searchMetadata({ query: q.trim(), gameName, gameId })
      if (n === seq.current) {
        searched.current = q.trim()
        setResult(r)
      }
    } catch (e) {
      if (n === seq.current) setError(errorText(e))
    } finally {
      if (n === seq.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (auto && ready && !preset && initialQuery.trim()) void run(initialQuery)
    // Only on first show: later searches are started by the user.
  }, [ready])

  if (!ready)
    return (
      <div className="meta-search off">
        <Search size={16} />
        <span className="grow muted small">{reason ?? t('Install a game details plugin to search for descriptions and art.')}</span>
        {pluginId && (
          <button className="btn sm" onClick={() => onSetup(pluginId)}>
            <Settings2 size={14} /> {t('Set up')}
          </button>
        )}
      </div>
    )

  const failed = result?.sources.filter((s) => s.error) ?? []
  return (
    <div className="meta-search">
      <form
        className="meta-search-bar"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <Search size={15} className="meta-search-icon" />
        <input className="native" value={query} placeholder={t('Game title')} onChange={(e) => setQuery(e.target.value)} />
        <button className="btn sm" type="submit" disabled={busy || !query.trim()}>
          {busy ? <Loader2 className="spin" size={14} /> : null}
          {t('Find details')}
        </button>
      </form>

      {error && (
        <div className="meta-note error">
          <AlertTriangle size={13} /> {error}
        </div>
      )}

      {result && (
        <>
          {result.results.length === 0 && !busy ? (
            <div className="meta-note muted">{t('Nothing found. Try another title.')}</div>
          ) : (
            <div className="meta-results" role="listbox" aria-label={t('Search results')}>
              {result.results.map((c, i) => {
                const on = sameCandidate(c, selected)
                return (
                  <button
                    key={`${c.source.template}|${c.id ?? c.title}|${i}`}
                    role="option"
                    aria-selected={on}
                    className={`meta-card ${on ? 'on' : ''}`}
                    onClick={() => onSelect(on ? null : c, searched.current)}
                    title={c.description}
                  >
                    {c.media?.poster ? (
                      <img src={c.media.poster} alt="" />
                    ) : (
                      <div className="meta-card-blank">
                        <ImageOff size={18} />
                      </div>
                    )}
                    <div className="meta-card-text">
                      <div className="meta-card-title">{c.title}</div>
                      <div className="meta-card-sub">{[c.releaseDate?.slice(0, 4), c.developer].filter(Boolean).join(' · ')}</div>
                      <div className="meta-card-source">{c.source.name}</div>
                    </div>
                    {on && (
                      <span className="meta-card-check">
                        <Check size={12} />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
          {failed.length > 0 && (
            <div className="meta-note warn">
              <AlertTriangle size={13} />
              {failed.map((s) => `${s.name}: ${t(s.error!)}`).join(' · ')}
            </div>
          )}
        </>
      )}
    </div>
  )
}

const FIELD_LABEL: Record<MetadataField, string> = {
  info: 'Title and description',
  genres: 'Genres and tags',
  images: 'Poster and screenshots',
  videos: 'Videos'
}

/** Checkboxes for which parts of a result to take. */
export function MetadataFieldPicker({ candidate, value, onChange }: { candidate: MetadataCandidate; value: MetadataField[]; onChange(v: MetadataField[]): void }) {
  const available = availableFields(candidate)
  return (
    <div className="chips tight">
      {available.map((f) => (
        <button key={f} className={`chip sm ${value.includes(f) ? 'active' : ''}`} onClick={() => onChange(value.includes(f) ? value.filter((x) => x !== f) : [...value, f])}>
          {value.includes(f) && <Check size={12} />} {t(FIELD_LABEL[f])}
        </button>
      ))}
    </div>
  )
}
