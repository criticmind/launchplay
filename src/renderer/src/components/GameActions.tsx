import { Download, Heart, Loader2, Play, RefreshCw } from 'lucide-react'
import type { LibraryGame } from '../../../shared/types'
import { bytes } from '../format'
import { buildOf } from '../platform'
import { useStore } from '../store'

/** Primary action for a game, reflecting its install state: Play / Install / progress / Update. */
export function PrimaryAction({ game, size = 'lg' }: { game: LibraryGame; size?: 'lg' | 'md' | 'sm' }) {
  const { play, install, running, playing } = useStore()
  const st = game.state.install
  const id = game.manifest.id
  const cls = `btn primary ${size}`
  if (running === id)
    return (
      <button className={cls} disabled>
        <Loader2 className="spin" size={18} /> Запуск…
      </button>
    )
  if (playing.includes(id))
    return (
      <button className={cls} disabled>
        <Play size={18} fill="currentColor" /> В игре
      </button>
    )
  switch (st.kind) {
    case 'installed':
      return (
        <button className={cls} onClick={() => play(id)}>
          <Play size={18} fill="currentColor" /> Играть
        </button>
      )
    case 'update-available':
      return (
        <button className={cls} onClick={() => play(id)} title={`Доступно обновление ${st.latest}`}>
          <Play size={18} fill="currentColor" /> Играть
        </button>
      )
    case 'installing':
      return (
        <button className={`${cls} installing`} disabled style={{ ['--p' as string]: `${st.progress * 100}%` }}>
          <Loader2 className="spin" size={18} /> {Math.round(st.progress * 100)}%
        </button>
      )
    case 'not-installed': {
      const build = buildOf(game)
      if (!build)
        return (
          <button className={`${cls} secondary-primary`} disabled title="В манифесте нет сборки для вашей системы">
            <Download size={18} /> Нет сборки
          </button>
        )
      return (
        <button className={`${cls} secondary-primary`} onClick={() => install(id)}>
          <Download size={18} /> Установить
          {size === 'lg' && build.sizeBytes > 0 && <span className="btn-sub">{bytes(build.sizeBytes)}</span>}
        </button>
      )
    }
  }
}

export function UpdateButton({ game }: { game: LibraryGame }) {
  const { install } = useStore()
  if (game.state.install.kind !== 'update-available') return null
  return (
    <button className="btn glass" onClick={() => install(game.manifest.id)}>
      <RefreshCw size={16} /> Обновить до {game.state.install.latest}
    </button>
  )
}

export function FavoriteButton({ game, variant = 'glass' }: { game: LibraryGame; variant?: 'glass' | 'ghost' | 'overlay' }) {
  const { toggleFavorite } = useStore()
  const fav = game.state.favorite
  return (
    <button
      className={`icon-btn ${variant} ${fav ? 'fav' : ''}`}
      aria-pressed={fav}
      title={fav ? 'Убрать из избранного' : 'В избранное'}
      onClick={(e) => {
        e.stopPropagation()
        toggleFavorite(game.manifest.id)
      }}
    >
      <Heart size={18} fill={fav ? 'currentColor' : 'none'} />
    </button>
  )
}
