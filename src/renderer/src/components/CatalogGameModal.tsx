import { Download, ExternalLink, Library, Loader2, Plus, Puzzle, Users, Wrench, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { installMethodOf, platformName } from '../../../shared/plugins'
import { localizedTitle, localizeManifest } from '../../../shared/locales'
import { gameSecurity } from '../../../shared/security'
import type { CatalogEntry, CatalogGamePreview, GameLink } from '../../../shared/types'
import { api, errorText } from '../api'
import { bytes, date } from '../format'
import { language, t } from '../i18n'
import { isInstalled, useStore } from '../store'
import { Cover } from './Cover'
import { Markdown } from './Markdown'
import { SecurityBadge } from './SecurityBadge'
import { genreList } from '../genres'

/**
 * A catalog game before it is added: the same details as the game page (art, description,
 * screenshots, builds) and buttons to add it, or to add and install (or download) it at once.
 * The game comes from a connected catalog (`catalogId`) or from a link (`link`): a manifest,
 * a game folder, a repository, or a game of a catalog that is not connected.
 */
export function CatalogGameModal({
  catalogId,
  link,
  entry,
  initial,
  onClose
}: {
  catalogId?: string
  link?: GameLink
  entry: Pick<CatalogEntry, 'id' | 'title' | 'titles' | 'poster' | 'genres'>
  /** The preview when it was already read (a game opened by a link). */
  initial?: CatalogGamePreview
  onClose(): void
}) {
  const { games, navigate, install, toast } = useStore()
  const [data, setData] = useState<CatalogGamePreview | null>(initial ?? null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'add' | 'install' | null>(null)
  const linkUrl = link?.url
  const linkGame = link?.gameId

  useEffect(() => {
    let live = true
    if (!initial) {
      const load = catalogId ? api.previewCatalogGame(catalogId, entry.id) : api.previewLinkGame({ url: linkUrl ?? '', ...(linkGame ? { gameId: linkGame } : {}) })
      load.then(
        (p) => live && setData(p),
        (e) => live && setError(errorText(e))
      )
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      live = false
      window.removeEventListener('keydown', onKey)
    }
  }, [catalogId, linkUrl, linkGame, entry.id, initial, onClose])

  const m = data && localizeManifest(data.manifest, language())
  const title = m?.title ?? localizedTitle(entry, language())
  // A game opened by a link may not know its id until its metadata is read.
  const gameId = data?.manifest.id ?? entry.id
  const inLibrary = games.find((g) => g.manifest.id === gameId)
  const plan = data?.run
  const build = plan?.ok ? plan.build : undefined
  // A single file that needs no setup is just downloaded; anything else is installed.
  const downloadOnly = !!build && installMethodOf(build) === 'file' && !data?.setup

  const add = async (thenInstall: boolean) => {
    setBusy(thenInstall ? 'install' : 'add')
    try {
      const added = inLibrary ?? (await (catalogId ? api.addFromCatalog(catalogId, entry.id) : api.addFromLink(link!)))
      if (thenInstall) await install(added.manifest.id)
      else toast(t('«{title}» added to the library', { title }))
      onClose()
    } catch (e) {
      toast(t('Could not add «{title}»: {error}', { title, error: errorText(e) }))
    } finally {
      setBusy(null)
    }
  }

  const security = m ? gameSecurity(m) : null
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="game-preview" role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <section className="game-preview-hero" style={{ ['--tint' as string]: m?.media.accentColor }}>
          {m && <Cover src={m.media.hero} title={title} kind="hero" />}
          <div className="catalog-preview-shade" />
          <button className="icon-btn glass catalog-preview-close" onClick={onClose} aria-label={t('Close')}>
            <X size={18} />
          </button>
          <div className="game-preview-head">
            <div className="game-preview-poster">
              <Cover src={m?.media.poster ?? entry.poster} title={title} />
            </div>
            <div className="game-preview-info">
              {m?.developer && <div className="eyebrow">{m.developer}</div>}
              <h2>{title}</h2>
              {m?.tagline && <p className="game-preview-tagline">{m.tagline}</p>}
              <div className="hero-meta">
                {m?.ageRating && <span className="rating">{m.ageRating}</span>}
                <SecurityBadge summary={security} size="md" label />
                <span>{genreList(m?.genres ?? entry.genres)}</span>
                {m?.releaseDate && <span>{m.releaseDate.slice(0, 4)}</span>}
                {m?.players && (
                  <span>
                    <Users size={13} /> {m.players.max > 1 ? `1–${m.players.max}` : '1'}
                  </span>
                )}
              </div>
              <div className="row-gap">
                {inLibrary ? (
                  <>
                    <button
                      className="btn primary"
                      onClick={() => {
                        navigate({ page: 'game', id: gameId })
                        onClose()
                      }}
                    >
                      <Library size={16} /> {t('Open in library')}
                    </button>
                    {!isInstalled(inLibrary) && inLibrary.state.install.kind !== 'installing' && build && (
                      <button className="btn glass" disabled={!!busy} onClick={() => add(true)}>
                        {busy === 'install' ? <Loader2 size={16} className="spin" /> : <Download size={16} />} {downloadOnly ? t('Download') : t('Install')}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {build ? (
                      <button className="btn primary" disabled={!!busy || !data} onClick={() => add(true)}>
                        {busy === 'install' ? <Loader2 size={16} className="spin" /> : <Download size={16} />} {downloadOnly ? t('Download') : t('Install')}
                        {build.sizeBytes > 0 && <span className="btn-note">{bytes(build.sizeBytes)}</span>}
                      </button>
                    ) : (
                      data && (
                        <button className="btn primary" disabled title={t('No installed plugin can run this game')}>
                          <Puzzle size={16} /> {data.manifest.builds.length ? t('Needs a plugin') : t('No builds')}
                        </button>
                      )
                    )}
                    <button className="btn glass" disabled={!!busy || (!data && !error)} onClick={() => add(false)}>
                      {busy === 'add' ? <Loader2 size={16} className="spin" /> : <Plus size={16} />} {t('Add to library')}
                    </button>
                  </>
                )}
              </div>
              {plan?.ok && (
                <div className="game-preview-run">
                  {plan.native ? t('Runs natively') : t('Runs with {plugin}', { plugin: plan.pluginName })}
                  {data?.setup && (
                    <span>
                      {' · '}
                      <Wrench size={12} /> {t('runs its setup after downloading')}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
        <div className="game-preview-body">
          {error ? (
            <div className="form-error">{t('Could not read the game details: {error}', { error })}</div>
          ) : !m ? (
            <div className="empty small">
              <Loader2 size={18} className="spin" /> {t('Loading…')}
            </div>
          ) : (
            <div className="overview">
              <div className="overview-main">
                {m.description && <Markdown className="description" source={m.description} />}
                {m.media.screenshots.length > 0 && (
                  <div className="shots-strip">
                    {m.media.screenshots.slice(0, 3).map((s) => (
                      <img key={s} src={s} alt="" />
                    ))}
                  </div>
                )}
                {m.tags && (
                  <div className="chips">
                    {m.tags.map((tag) => (
                      <span key={tag} className="chip static">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <aside className="info-card">
                <Info label={t('Developer')} value={m.developer || '—'} />
                {m.publisher && <Info label={t('Publisher')} value={m.publisher} />}
                <Info label={t('Release date')} value={date(m.releaseDate)} />
                <Info label={t('Version')} value={build?.version ?? '—'} />
                <Info label={t('Size')} value={build?.sizeBytes ? bytes(build.sizeBytes) : '—'} />
                <Info label={t('Platforms')} value={[...new Set(m.builds.map((b) => platformName(b.platform)))].join(', ') || '—'} />
                {m.website && (
                  <a className="link-row" href={m.website} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} /> {t('Website')}
                  </a>
                )}
              </aside>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-row">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  )
}
