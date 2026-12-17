import { ChevronLeft, ChevronRight, Download, Play } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import type { LibraryGame } from '../../../shared/types'
import { playtime, relativeTime } from '../format'
import { isInstalled, useStore } from '../store'
import { gameSecurity } from '../../../shared/security'
import { FavoriteButton } from './GameActions'
import { SecurityBadge } from './SecurityBadge'
import { t } from '../i18n'
import { genreList } from '../genres'

function StatusBadge({ game }: { game: LibraryGame }) {
  const st = game.state.install
  if (st.kind === 'installing')
    return (
      <div className="card-progress">
        <div style={{ width: `${st.progress * 100}%` }} />
      </div>
    )
  if (st.kind === 'update-available') return <span className="badge accent">{t('Update')}</span>
  if (st.kind === 'not-installed') return <span className="badge muted">{t('Not installed')}</span>
  return null
}

/** 2:3 poster, Apple TV / Epic style, with quick actions on hover. */
export function PosterCard({ game, subtitle }: { game: LibraryGame; subtitle?: ReactNode }) {
  const { navigate, play, install } = useStore()
  const id = game.manifest.id
  const installed = isInstalled(game)
  return (
    <div className="poster-card" onClick={() => navigate({ page: 'game', id })} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate({ page: 'game', id })}>
      <div className="poster" style={{ backgroundColor: game.manifest.media.accentColor }}>
        <img src={game.manifest.media.poster} alt="" loading="lazy" draggable={false} />
        <div className="poster-security">
          <SecurityBadge summary={gameSecurity(game.manifest)} />
        </div>
        <StatusBadge game={game} />
        <div className="poster-hover">
          {game.state.install.kind !== 'installing' && (
            <button
              className="round-play"
              title={installed ? t('Play') : t('Install')}
              onClick={(e) => {
                e.stopPropagation()
                if (installed) play(id)
                else install(id)
              }}
            >
              {installed ? <Play size={22} fill="currentColor" /> : <Download size={20} />}
            </button>
          )}
          <div className="poster-hover-top">
            <FavoriteButton game={game} variant="overlay" />
          </div>
        </div>
      </div>
      <div className="card-title">{game.manifest.title}</div>
      <div className="card-sub">{subtitle ?? genreList(game.manifest.genres)}</div>
    </div>
  )
}

/** 16:9 card for "Continue playing". */
export function WideCard({ game }: { game: LibraryGame }) {
  const { navigate, play } = useStore()
  const id = game.manifest.id
  return (
    <div className="wide-card" onClick={() => navigate({ page: 'game', id })} tabIndex={0}>
      <div className="wide-art">
        <img src={game.manifest.media.hero} alt="" loading="lazy" draggable={false} />
        <div className="wide-shade" />
        <div className="poster-security">
          <SecurityBadge summary={gameSecurity(game.manifest)} />
        </div>
        <div className="wide-text">
          <div className="wide-title">{game.manifest.title}</div>
          <div className="wide-sub">
            {relativeTime(game.state.lastPlayedAt)} · {playtime(game.state.playtimeMinutes)}
          </div>
        </div>
        {isInstalled(game) && (
          <button
            className="round-play small"
            title={t('Play')}
            onClick={(e) => {
              e.stopPropagation()
              play(id)
            }}
          >
            <Play size={18} fill="currentColor" />
          </button>
        )}
      </div>
    </div>
  )
}

export function Shelf({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' })
  return (
    <section className="shelf">
      <div className="shelf-head">
        <h2>{title}</h2>
        <div className="shelf-tools">
          {action}
          <button className="icon-btn ghost" onClick={() => scroll(-1)} aria-label={t('Back')}>
            <ChevronLeft size={18} />
          </button>
          <button className="icon-btn ghost" onClick={() => scroll(1)} aria-label={t('Forward')}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className="shelf-row" ref={ref}>
        {children}
      </div>
    </section>
  )
}
