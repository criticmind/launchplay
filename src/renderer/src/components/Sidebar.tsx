import { Compass, Download, File, Folder, Heart, House, LibraryBig, Link2, Plus, Settings, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { byLastPlayed, useStore, visible, type Route } from '../store'
import { Menu } from './ui'
import { UpdateChip } from './UpdateChip'
import { t } from '../i18n'

function Item({ icon, label, active, onClick, badge }: { icon: ReactNode; label: string; active: boolean; onClick(): void; badge?: ReactNode }) {
  return (
    <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
      {badge}
    </button>
  )
}

export function Sidebar() {
  const { route, navigate, games, pickAndImport, openLink } = useStore()
  const is = (p: Route['page']) => route.page === p
  const favorites = visible(games).filter((g) => g.state.favorite).sort(byLastPlayed)
  const downloading = games.filter((g) => g.state.install.kind === 'installing')

  return (
    <aside className="sidebar">
      <div className="drag-region sidebar-top">
        <div className="brand">
          <div className="brand-mark">
            <svg viewBox="0 0 24 24" width="16" height="16">
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            </svg>
          </div>
          LaunchPlay
        </div>
      </div>
      <nav className="nav">
        <Item icon={<House size={18} />} label={t('Home')} active={is('home')} onClick={() => navigate({ page: 'home' })} />
        <Item icon={<LibraryBig size={18} />} label={t('Library')} active={is('library')} onClick={() => navigate({ page: 'library' })} />
        <Item icon={<Compass size={18} />} label={t('Catalogs')} active={is('catalogs')} onClick={() => navigate({ page: 'catalogs' })} />
        <Item
          icon={<Users size={18} />}
          label={t('Friends')}
          active={is('friends')}
          onClick={() => navigate({ page: 'friends' })}
          badge={<span className="pill soon">{t('soon')}</span>}
        />
      </nav>

      {favorites.length > 0 && (
        <>
          <div className="nav-section">
            <Heart size={12} /> {t('Favorites')}
          </div>
          <nav className="nav games">
            {favorites.map((g) => (
              <button
                key={g.manifest.id}
                className={`nav-game ${route.page === 'game' && route.id === g.manifest.id ? 'active' : ''}`}
                onClick={() => navigate({ page: 'game', id: g.manifest.id })}
              >
                <img src={g.manifest.media.poster} alt="" />
                <span>{g.manifest.title}</span>
              </button>
            ))}
          </nav>
        </>
      )}

      <div className="sidebar-bottom">
        <UpdateChip />
        {downloading.map((g) => {
          const st = g.state.install as Extract<typeof g.state.install, { kind: 'installing' }>
          return (
            <button key={g.manifest.id} className="download-chip" onClick={() => navigate({ page: 'game', id: g.manifest.id })}>
              <Download size={14} />
              <div className="download-info">
                <div className="download-title">{g.manifest.title}</div>
                <div className="progress thin">
                  <div style={{ width: `${st.progress * 100}%` }} />
                </div>
              </div>
              <span className="download-pct">{Math.round(st.progress * 100)}%</span>
            </button>
          )
        })}
        <Menu
          up
          align="left"
          items={[
            { label: t('File or archive…'), icon: <File size={16} />, onSelect: () => pickAndImport('file') },
            { label: t('Game folder…'), icon: <Folder size={16} />, onSelect: () => pickAndImport('folder') },
            { label: t('Link to a game or catalog…'), icon: <Link2 size={16} />, onSelect: () => openLink() }
          ]}
          trigger={(open) => <Item icon={<Plus size={18} />} label={t('Add game')} active={false} onClick={open} />}
        />
        <Item icon={<Settings size={18} />} label={t('Settings')} active={is('settings') || is('plugin')} onClick={() => navigate({ page: 'settings' })} />
      </div>
    </aside>
  )
}
