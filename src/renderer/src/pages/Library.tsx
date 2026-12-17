import { ArrowDownWideNarrow, CircleArrowUp, Eye, File, Folder, HardDriveDownload, LayoutGrid, Link2, List, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { PosterCard } from '../components/Cards'
import { FavoriteButton, PrimaryAction } from '../components/GameActions'
import { Segmented } from '../components/ui'
import { bytes, playtime, relativeTime } from '../format'
import { byLastPlayed, isInstalled, useStore, visible, type LibraryFilter } from '../store'
import { t } from '../i18n'
import { api } from '../api'
import { genreIds, genreLabel, genreList } from '../genres'

type Sort = 'recent' | 'title' | 'playtime' | 'added'

export function Library({ filter: initialFilter, query }: { filter?: LibraryFilter; query?: string }) {
  const { games, navigate, pickAndImport, openLink, toast, checkUpdates, checkingUpdates, updateGame } = useStore()
  const [filter, setFilter] = useState<LibraryFilter>(initialFilter ?? 'all')
  const [genre, setGenre] = useState<string | null>(null)
  const [sort, setSort] = useState<Sort>('recent')
  const [view, setView] = useState<'grid' | 'list'>('grid')

  // Hidden games are left out everywhere except the "Hidden" filter, which is the only way back to them.
  const hiddenCount = games.length - visible(games).length
  const showingHidden = filter === 'hidden'
  const outdated = visible(games).filter((g) => g.state.install.kind === 'update-available')
  const lib = showingHidden ? games.filter((g) => g.state.hidden) : visible(games)
  // Standard and custom genres in one list, sorted by the name shown.
  const genres = useMemo(() => [...new Set(lib.flatMap((g) => genreIds(g.manifest.genres)))].sort((a, b) => genreLabel(a).localeCompare(genreLabel(b))), [lib])

  const q = (query ?? '').trim().toLowerCase()
  const list = lib
    .filter((g) =>
      filter === 'installed'
        ? isInstalled(g)
        : filter === 'updates'
          ? g.state.install.kind === 'update-available'
          : filter === 'favorites' ? g.state.favorite : filter === 'not-installed' ? !isInstalled(g) : true
    )
    .filter((g) => !genre || genreIds(g.manifest.genres).includes(genre))
    .filter((g) => !q || [g.manifest.title, g.manifest.developer, ...g.manifest.genres, genreList(g.manifest.genres)].some((s) => s.toLowerCase().includes(q)))
    .sort((a, b) =>
      sort === 'title'
        ? a.manifest.title.localeCompare(b.manifest.title)
        : sort === 'playtime'
          ? b.state.playtimeMinutes - a.state.playtimeMinutes
          : sort === 'added'
            ? b.state.addedAt.localeCompare(a.state.addedAt)
            : byLastPlayed(a, b)
    )

  return (
    <div className="page-pad">
      <div className="page-head">
        <h1>{q ? t('Search: «{query}»', { query: query ?? '' }) : t('Library')}</h1>
        <span className="count">{list.length}</span>
        <div className="page-head-actions">
          {outdated.length > 0 && (
            <button className="btn primary sm" onClick={() => outdated.forEach((g) => void updateGame(g.manifest.id))}>
              <CircleArrowUp size={14} /> {t('Update all')}
            </button>
          )}
          <button className="btn sm" disabled={checkingUpdates} onClick={() => checkUpdates()} title={t('Look for new versions of installed games')}>
            <RefreshCw size={14} className={checkingUpdates ? 'spin' : ''} /> {checkingUpdates ? t('Checking…') : t('Check for updates')}
          </button>
        </div>
      </div>
      <div className="toolbar">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('All') },
            { value: 'installed', label: t('Installed#filter') },
            ...(outdated.length || filter === 'updates' ? [{ value: 'updates' as const, label: `${t('Updates#filter')} · ${outdated.length}` }] : []),
            { value: 'favorites', label: t('Favorites') },
            { value: 'not-installed', label: t('Not installed#filter') },
            ...(hiddenCount > 0 || showingHidden ? [{ value: 'hidden' as const, label: `${t('Hidden#filter')} · ${hiddenCount}` }] : [])
          ]}
        />
        <div className="toolbar-spacer" />
        <label className="select">
          <ArrowDownWideNarrow size={15} />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="recent">{t('Recent')}</option>
            <option value="title">{t('By title')}</option>
            <option value="playtime">{t('By playtime')}</option>
            <option value="added">{t('Recently added')}</option>
          </select>
        </label>
        <Segmented
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'grid', label: <LayoutGrid size={15} /> },
            { value: 'list', label: <List size={15} /> }
          ]}
        />
      </div>
      <div className="chips">
        <button className={`chip ${!genre ? 'active' : ''}`} onClick={() => setGenre(null)}>
          {t('All genres')}
        </button>
        {genres.map((g) => (
          <button key={g} className={`chip ${genre === g ? 'active' : ''}`} onClick={() => setGenre(genre === g ? null : g)}>
            {genreLabel(g)}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="empty">
          <p>{showingHidden && !q ? t('No hidden games.') : t('Nothing found.')}</p>
          {!showingHidden && (
            <button className="btn" onClick={() => navigate({ page: 'catalogs' })}>
              {t('Open catalogs')}
            </button>
          )}
        </div>
      ) : view === 'grid' ? (
        <div className="grid">
          {list.map((g) => (
            <PosterCard key={g.manifest.id} game={g} subtitle={isInstalled(g) ? playtime(g.state.playtimeMinutes) : undefined} />
          ))}
        </div>
      ) : (
        <div className="table">
          {list.map((g) => (
            <div key={g.manifest.id} className="row" onClick={() => navigate({ page: 'game', id: g.manifest.id })}>
              <img src={g.manifest.media.poster} alt="" />
              <div className="row-main">
                <div className="row-title">{g.manifest.title}</div>
                <div className="row-sub">
                  {g.manifest.developer} · {genreList(g.manifest.genres, ', ')}
                </div>
              </div>
              <div className="row-col">{relativeTime(g.state.lastPlayedAt)}</div>
              <div className="row-col">{playtime(g.state.playtimeMinutes)}</div>
              <div className="row-col">{isInstalled(g) && 'sizeBytes' in g.state.install ? bytes(g.state.install.sizeBytes) : '—'}</div>
              <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                {g.state.hidden && (
                  <button
                    className="icon-btn ghost"
                    title={t('Show in library')}
                    onClick={() => api.setHidden(g.manifest.id, false).then(() => toast(t('«{title}» is back in the library', { title: g.manifest.title })))}
                  >
                    <Eye size={16} />
                  </button>
                )}
                <FavoriteButton game={g} variant="ghost" />
                <PrimaryAction game={g} size="sm" />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="import-hint">
        <HardDriveDownload size={22} />
        <div className="grow">
          <b>{t('Have a game on disk or a link to it?')}</b>
          <div className="small">{t('Drop an archive, installer, game folder or a link onto the window. It is installed and kept just like catalog games.')}</div>
        </div>
        <button className="btn sm" onClick={() => pickAndImport('file')}>
          <File size={14} /> {t('File…')}
        </button>
        <button className="btn sm" onClick={() => pickAndImport('folder')}>
          <Folder size={14} /> {t('Folder…')}
        </button>
        <button className="btn sm" onClick={() => openLink()} title={t('Link to a game or catalog…')}>
          <Link2 size={14} /> {t('Link…')}
        </button>
      </div>
    </div>
  )
}
