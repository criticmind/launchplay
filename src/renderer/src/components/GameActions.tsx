import { Download, Heart, Loader2, Play, Puzzle, RefreshCw } from 'lucide-react'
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
          <Loader2 className="spin" size={18} />{' '}
          {st.step === 'setup' ? t('Running setup…') : st.step === 'update' ? t('Updating…') : st.from ? t('Updating {percent}%', { percent: Math.round(st.progress * 100) }) : `${Math.round(st.progress * 100)}%`}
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
  const { updateGame } = useStore()
  if (game.state.install.kind !== 'update-available') return null
  return (
    <button className="btn glass" onClick={() => updateGame(game.manifest.id)} title={t('Installed: {version}', { version: game.state.install.version })}>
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
  const run = game.run
  const open = (id?: string) => navigate(id ? { page: 'plugin', id } : { page: 'settings' })
  const nameOf = (id: string) => t(plugins.find((p) => p.id === id)?.name ?? id)

  if (!run || game.state.install.kind === 'installing') return null
  if (run.ok) {
    // A game's own script that needs a plugin (e.g. calls Wine itself).
    if (run.launch.requires.length)
      return (
        <button className="run-note" onClick={() => open(run.launch.requires[0])}>
          <Puzzle size={14} /> {t('Starts with its own launcher, uses {plugin}', { plugin: run.launch.requires.map(nameOf).join(', ') })}
        </button>
      )
    return run.native ? null : (
      <button className="run-note" onClick={() => open(run.pluginId)}>
        <Puzzle size={14} /> {t('Made for {platform}, runs through {plugin}', { platform: platformName(run.build.platform), plugin: t(run.pluginName) })}
      </button>
    )
  }
  if (!run.platforms.length) return null
  const blocked = run.blocked[0]
  const needs = run.missing?.map((alts) => alts.map(capitalize).join(` ${t('or')} `)).join(', ')
  const text = blocked
    ? blocked.reason === 'disabled'
      ? t('Needs the {plugin} plugin, which is turned off.', { plugin: t(blocked.pluginName) })
      : `${t(blocked.pluginName)}: ${t(blocked.message ?? 'not available')}`
    : needs
      ? t('Needs {plugin}. Install a plugin that provides it.', { plugin: needs })
      : t('Made for {platform}. Install a plugin that runs games for it.', { platform: run.platforms.map(platformName).join(', ') })
  return (
    <button className="run-note warn" onClick={() => open(blocked?.pluginId)}>
      <Puzzle size={14} /> {text} <span className="run-note-action">{blocked ? t('Set up') : t('Plugins')}</span>
    </button>
  )
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
