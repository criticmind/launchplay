import { Clock, Compass, FolderPlus, Info, Library } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Catalog } from '../../../shared/types'
import { api } from '../api'
import { PosterCard, Shelf, WideCard } from '../components/Cards'
import { FavoriteButton, PrimaryAction, UpdateButton } from '../components/GameActions'
import { playtime, relativeTime } from '../format'
import { byLastPlayed, isInstalled, useStore, visible } from '../store'
import { t } from '../i18n'
import { genreList } from '../genres'

export function Home() {
  const { games, navigate, loading, pickAndImport } = useStore()
  const [discover, setDiscover] = useState<Catalog['games']>([])

  const lib = visible(games)
  const played = lib.filter((g) => g.state.lastPlayedAt).sort(byLastPlayed)
  const hero = played[0] ?? lib[0]
  const recent = played.slice(1, 6)
  const favorites = lib.filter((g) => g.state.favorite).sort(byLastPlayed)
  const installed = lib.filter(isInstalled).sort(byLastPlayed)
  const rest = lib.filter((g) => !isInstalled(g)).sort((a, b) => a.manifest.title.localeCompare(b.manifest.title))

  useEffect(() => {
    // "New in your catalogs": catalog entries not yet in the library.
    api.listCatalogs().then(async (cs) => {
      const all = await Promise.all(cs.filter((c) => c.enabled).map((c) => api.getCatalog(c.id)))
      const ids = new Set(games.map((g) => g.manifest.id))
      setDiscover(all.flatMap((c) => c?.games ?? []).filter((e) => !ids.has(e.id)))
    })
  }, [games.length])

  if (loading) return <div className="page-pad" />
  if (!hero)
    return (
      <div className="page-pad welcome">
        <div className="welcome-icon">
          <Library size={34} />
        </div>
        <h1>{t('Your library is empty')}</h1>
        <p className="muted lead">
          {t('Connect a catalog (a JSON file listing games, on GitHub or your own server) and add games from it. Or add a game straight from disk.')}
        </p>
        <div className="row-gap welcome-actions">
          <button className="btn primary md" onClick={() => navigate({ page: 'catalogs' })}>
            <Compass size={18} /> {t('Catalogs')}
          </button>
          <button className="btn" onClick={() => pickAndImport('folder')}>
            <FolderPlus size={18} /> {t('Add from disk')}
          </button>
        </div>
        {discover.length > 0 && (
          <Shelf title={t('New in your catalogs')}>
            {discover.map((e) => (
              <div key={e.id} className="poster-card" onClick={() => navigate({ page: 'catalogs' })}>
                <div className="poster">{e.poster && <img src={e.poster} alt="" loading="lazy" />}</div>
                <div className="card-title">{e.title}</div>
                <div className="card-sub">{genreList(e.genres)}</div>
              </div>
            ))}
          </Shelf>
        )}
      </div>
    )

  return (
    <div className="home">
      <section className="hero" style={{ ['--tint' as string]: hero.manifest.media.accentColor }}>
        <img className="hero-art" src={hero.manifest.media.hero} alt="" />
        <div className="hero-shade" />
        <div className="hero-content">
          <div className="eyebrow">
            {hero.state.lastPlayedAt ? (
              <>
                <Clock size={14} /> {t('Continue')} · {relativeTime(hero.state.lastPlayedAt)}
              </>
            ) : (
              <>{t('Recently added')}</>
            )}
          </div>
          <h1 className="hero-title">{hero.manifest.title}</h1>
          <p className="hero-tagline">{hero.manifest.tagline}</p>
          <div className="hero-meta">
            <span>{genreList(hero.manifest.genres)}</span>
            {hero.state.playtimeMinutes > 0 && <span>{t('{time} played', { time: playtime(hero.state.playtimeMinutes) })}</span>}
          </div>
          <div className="hero-actions">
            <PrimaryAction game={hero} />
            <UpdateButton game={hero} />
            <button className="btn glass" onClick={() => navigate({ page: 'game', id: hero.manifest.id })}>
              <Info size={18} /> {t('Details')}
            </button>
            <FavoriteButton game={hero} />
          </div>
        </div>
      </section>

      <div className="shelves">
        {recent.length > 0 && (
          <Shelf title={t('Recent')}>
            {recent.map((g) => (
              <WideCard key={g.manifest.id} game={g} />
            ))}
          </Shelf>
        )}

        {favorites.length > 0 && (
          <Shelf
            title={t('Favorites')}
            action={
              <button className="link" onClick={() => navigate({ page: 'library', filter: 'favorites' })}>
                {t('All')}
              </button>
            }
          >
            {favorites.map((g) => (
              <PosterCard key={g.manifest.id} game={g} />
            ))}
          </Shelf>
        )}

        {installed.length > 0 && (
          <Shelf
            title={t('Installed')}
            action={
              <button className="link" onClick={() => navigate({ page: 'library', filter: 'installed' })}>
                {t('All')}
              </button>
            }
          >
            {installed.map((g) => (
              <PosterCard key={g.manifest.id} game={g} subtitle={playtime(g.state.playtimeMinutes)} />
            ))}
          </Shelf>
        )}

        {rest.length > 0 && (
          <Shelf title={t('In library')}>
            {rest.map((g) => (
              <PosterCard key={g.manifest.id} game={g} />
            ))}
          </Shelf>
        )}

        {discover.length > 0 && (
          <Shelf
            title={t('New in your catalogs')}
            action={
              <button className="link" onClick={() => navigate({ page: 'catalogs' })}>
                {t('Catalogs')}
              </button>
            }
          >
            {discover.map((e) => (
              <div key={e.id} className="poster-card" onClick={() => navigate({ page: 'catalogs' })}>
                <div className="poster">
                  <img src={e.poster} alt="" loading="lazy" />
                </div>
                <div className="card-title">{e.title}</div>
                <div className="card-sub">{genreList(e.genres)}</div>
              </div>
            ))}
          </Shelf>
        )}
      </div>
    </div>
  )
}
