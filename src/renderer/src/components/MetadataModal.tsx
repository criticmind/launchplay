import { ExternalLink, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { availableFields, type MetadataCandidate, type MetadataField, type MetadataSearchResult } from '../../../shared/metadata'
import type { LibraryGame } from '../../../shared/types'
import { api, errorText } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { MetadataFieldPicker, MetadataSearch } from './MetadataSearch'
import { Modal } from './ui'
import { genreList } from '../genres'

/**
 * "Find game details" on the game page: search the sources, pick a result, choose which parts
 * to take. With `refreshed`, it opens on the current version of the linked result instead.
 */
export function MetadataModal({ game, refreshed, onClose }: { game: LibraryGame; refreshed?: MetadataCandidate; onClose(): void }) {
  const { toast, navigate } = useStore()
  const link = game.state.metadata
  const [selected, setSelected] = useState<MetadataCandidate | null>(refreshed ?? null)
  const [query, setQuery] = useState(link?.query ?? game.manifest.title)
  const [fields, setFields] = useState<MetadataField[]>(() => fieldsFor(refreshed ?? null, link?.fields))
  const [busy, setBusy] = useState(false)
  const preset: MetadataSearchResult | undefined = refreshed
    ? { results: [refreshed], sources: [{ template: refreshed.source.template, name: refreshed.source.name, count: 1 }] }
    : undefined

  function fieldsFor(c: MetadataCandidate | null, previous?: MetadataField[]): MetadataField[] {
    if (!c) return []
    const avail = availableFields(c)
    // Refreshing from the same source keeps the parts taken last time.
    const keep = previous && link && c.source.template === link.template && (c.id && link.resultId ? c.id === link.resultId : c.title === link.title)
    return keep ? avail.filter((f) => previous.includes(f)) : avail
  }

  async function apply() {
    if (!selected) return
    setBusy(true)
    try {
      await api.applyMetadata(game.manifest.id, selected, { fields, query })
      toast(t('Details of «{title}» updated from {source}', { title: selected.title, source: selected.source.name }))
      onClose()
    } catch (e) {
      setBusy(false)
      toast(t('Could not update the details: {error}', { error: errorText(e) }))
    }
  }

  return (
    <Modal
      title={refreshed ? t('Update details') : t('Find game details')}
      onClose={onClose}
      actions={
        <>
          <button className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn primary" disabled={!selected || !fields.length || busy} onClick={apply}>
            {busy && <Loader2 className="spin" size={16} />}
            {t('Apply')}
          </button>
        </>
      }
    >
      <div className="meta-modal">
        <MetadataSearch
          initialQuery={query}
          gameName={game.manifest.title}
          gameId={game.manifest.id}
          auto={!refreshed}
          preset={preset}
          selected={selected}
          onSelect={(c, q) => {
            setSelected(c)
            setQuery(q)
            setFields(fieldsFor(c, link?.fields))
          }}
          onSetup={(id) => {
            onClose()
            navigate({ page: 'plugin', id })
          }}
        />
        {selected && (
          <div className="meta-preview">
            <div className="meta-preview-head">
              <b>{selected.title}</b>
              <span className="muted small">
                {[selected.releaseDate?.slice(0, 4), selected.developer, genreList(selected.genres, ', ')].filter(Boolean).join(' · ')}
              </span>
              {selected.url && (
                <a className="link small" href={selected.url} target="_blank" rel="noreferrer">
                  <ExternalLink size={12} /> {selected.source.name}
                </a>
              )}
            </div>
            {selected.description && <p className="meta-preview-text">{selected.description}</p>}
            <div className="field-label">{t('Take from this result')}</div>
            <MetadataFieldPicker candidate={selected} value={fields} onChange={setFields} />
          </div>
        )}
      </div>
    </Modal>
  )
}
