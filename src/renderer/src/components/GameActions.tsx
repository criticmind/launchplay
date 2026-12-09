import { Download, Heart, Loader2, Play, Puzzle, RefreshCw } from 'lucide-react'
import { NATIVE_PLUGIN_ID } from '../../../shared/builtin-plugins'
import { platformName } from '../../../shared/plugins'
import type { LibraryGame } from '../../../shared/types'
import { bytes } from '../format'
import { buildOf } from '../platform'
import { useStore } from '../store'
import { t } from '../i18n'

/** Primary action for a game, reflecting its install state: Play / Install / progress / Update. */
export function PrimaryAction({ game, size = 'lg' }: { game: LibraryGame; size?: 'lg' | 'md' | 'sm' }) {
  const { play, install, running, playing } = useStore()
  const st = game.state.install
  const id = game.manifest.id
  const cls = `btn primary ${size}`
  if (running === id)
    return (
      <button className={cls} disabled>
        <Loader2 className="spin" size={18} /> {t('Starting…')}
      </button>
    )
  if (playing.includes(id))
    return (
      <button className={cls} disabled>
        <Play size={18} fill="currentColor" /> {t('Playing')}
      </button>
    )
  switch (st.kind) {
    case 'installed':
      return (
        <button className={cls} onClick={() => play(id)}>
          <Play size={18} fill="currentColor" /> {t('Play')}
        </button>
      )
    case 'update-available':
      return (
        <button className={cls} onClick={() => play(id)} title={t('Update {version} available', { version: st.latest })}>
          <Play size={18} fill="currentColor" /> {t('Play')}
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
      if (!build && game.run && !game.run.ok && game.run.platforms.length)
        return (
          <button className={`${cls} secondary-primary`} disabled title={t('No installed plugin can run this game')}>
            <Puzzle size={18} /> {t('Needs a plugin')}
          </button>
        )
      if (!build)
        return (
          <button className={`${cls} secondary-primary`} disabled title={t('The manifest has no build for your system')}>
            <Download size={18} /> {t('No build')}
          </button>
        )
      return (
        <button className={`${cls} secondary-primary`} onClick={() => install(id)}>
          <Download size={18} /> {t('Install')}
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
      <RefreshCw size={16} /> {t('Update to {version}', { version: game.state.install.latest })}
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
      title={fav ? t('Remove from favorites') : t('Add to favorites')}
      onClick={(e) => {
        e.stopPropagation()
        toggleFavorite(game.manifest.id)
      }}
    >
      <Heart size={18} fill={fav ? 'currentColor' : 'none'} />
    </button>
  )
}

/**
 * One line under the game's actions about how it runs here: through which plugin, or which
 * plugin it needs and why it cannot be used, with a way to fix that.
 */
export function RunNote({ game }: { game: LibraryGame }) {
  const { navigate, plugins } = useStore()
  const st = game.state.install
  const run = game.run
  const open = (id?: string) => navigate(id ? { page: 'plugin', id } : { page: 'settings' })
  const installedWith = st.kind === 'installed' || st.kind === 'update-available' ? st.runner : undefined

  if (installedWith && installedWith !== NATIVE_PLUGIN_ID) {
    const name = plugins.find((p) => p.id === installedWith)?.name ?? installedWith
    return (
      <button className="run-note" onClick={() => open(installedWith)}>
        <Puzzle size={14} /> {t('Runs through {plugin}', { plugin: t(name) })}
      </button>
    )
  }
  if (!run || installedWith || st.kind === 'installing') return null
  if (run.ok)
    return run.native ? null : (
      <button className="run-note" onClick={() => open(run.pluginId)}>
        <Puzzle size={14} /> {t('Made for {platform}, runs through {plugin}', { platform: platformName(run.build.platform), plugin: t(run.pluginName) })}
      </button>
    )
  if (!run.platforms.length) return null
  const blocked = run.blocked[0]
  const text = !blocked
    ? t('Made for {platform}. Install a plugin that runs games for it.', { platform: run.platforms.map(platformName).join(', ') })
    : blocked.reason === 'disabled'
      ? t('Needs the {plugin} plugin, which is turned off.', { plugin: t(blocked.pluginName) })
      : `${t(blocked.pluginName)}: ${t(blocked.message ?? 'not available')}`
  return (
    <button className="run-note warn" onClick={() => open(blocked?.pluginId)}>
      <Puzzle size={14} /> {text} <span className="run-note-action">{blocked ? t('Set up') : t('Plugins')}</span>
    </button>
  )
}
