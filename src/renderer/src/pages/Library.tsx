import { ArrowDownWideNarrow, File, Folder, HardDriveDownload, LayoutGrid, List } from 'lucide-react'
import { useMemo, useState } from 'react'
import { PosterCard } from '../components/Cards'
import { FavoriteButton, PrimaryAction } from '../components/GameActions'
import { Segmented } from '../components/ui'
import { bytes, playtime, relativeTime } from '../format'
import { byLastPlayed, isInstalled, useStore, visible, type LibraryFilter } from '../store'

type Sort = 'recent' | 'title' | 'playtime' | 'added'

export function Library({ filter: initialFilter, query }: { filter?: LibraryFilter; query?: string }) {
  const { games, navigate, pickAndImport } = useStore()
  const [filter, setFilter] = useState<LibraryFilter>(initialFilter ?? 'all')
  const [genre, setGenre] = useState<string | null>(null)
  const [sort, setSort] = useState<Sort>('recent')
  const [view, setView] = useState<'grid' | 'list'>('grid')

  const lib = visible(games)
  const genres = useMemo(() => [...new Set(lib.flatMap((g) => g.manifest.genres))].sort(), [lib])

  const q = (query ?? '').trim().toLowerCase()
  const list = lib
    .filter((g) =>
      filter === 'installed' ? isInstalled(g) : filter === 'favorites' ? g.state.favorite : filter === 'not-installed' ? !isInstalled(g) : true
    )
    .filter((g) => !genre || g.manifest.genres.includes(genre))
    .filter((g) => !q || [g.manifest.title, g.manifest.developer, ...g.manifest.genres].some((s) => s.toLowerCase().includes(q)))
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
        <h1>{q ? `Поиск: «${query}»` : 'Библиотека'}</h1>
        <span className="count">{list.length}</span>
      </div>
      <div className="toolbar">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Все' },
            { value: 'installed', label: 'Установленные' },
            { value: 'favorites', label: 'Избранное' },
            { value: 'not-installed', label: 'Не установленные' }
          ]}
        />
        <div className="toolbar-spacer" />
        <label className="select">
          <ArrowDownWideNarrow size={15} />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="recent">Недавние</option>
            <option value="title">По названию</option>
            <option value="playtime">По времени в игре</option>
            <option value="added">Недавно добавленные</option>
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
          Все жанры
        </button>
        {genres.map((g) => (
          <button key={g} className={`chip ${genre === g ? 'active' : ''}`} onClick={() => setGenre(genre === g ? null : g)}>
            {g}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="empty">
          <p>Ничего не найдено.</p>
          <button className="btn" onClick={() => navigate({ page: 'catalogs' })}>
            Открыть каталоги
          </button>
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
                  {g.manifest.developer} · {g.manifest.genres.join(', ')}
                </div>
              </div>
              <div className="row-col">{relativeTime(g.state.lastPlayedAt)}</div>
              <div className="row-col">{playtime(g.state.playtimeMinutes)}</div>
              <div className="row-col">{isInstalled(g) && 'sizeBytes' in g.state.install ? bytes(g.state.install.sizeBytes) : '—'}</div>
              <div className="row-actions" onClick={(e) => e.stopPropagation()}>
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
          <b>Есть игра на диске?</b>
          <div className="small">Перетащите архив, установщик или папку с игрой в окно. Она установится и будет храниться так же, как игры из каталогов.</div>
        </div>
        <button className="btn sm" onClick={() => pickAndImport('file')}>
          <File size={14} /> Файл…
        </button>
        <button className="btn sm" onClick={() => pickAndImport('folder')}>
          <Folder size={14} /> Папка…
        </button>
      </div>
    </div>
  )
}
