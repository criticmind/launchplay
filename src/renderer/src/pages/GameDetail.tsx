import {
  ArchiveRestore,
  CircleArrowUp,
  Clock,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  HardDrive,
  MoreHorizontal,
  Play,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Users,
  X
} from 'lucide-react'
import { gameSecurity } from '../../../shared/security'
import { SecurityBadge } from '../components/SecurityBadge'
import { useEffect, useRef, useState } from 'react'
import type { LibraryGame, SaveBackup } from '../../../shared/types'
import { api, errorText } from '../api'
import { platformName } from '../../../shared/plugins'
import { FavoriteButton, PrimaryAction, RunNote, UpdateButton } from '../components/GameActions'
import { Menu, Modal, Segmented, Toggle } from '../components/ui'
import { MetadataModal } from '../components/MetadataModal'
import { Markdown } from '../components/Markdown'
import type { MetadataCandidate } from '../../../shared/metadata'
import { bytes, date, dateTime, playtime, relativeTime } from '../format'
import { buildOf } from '../platform'
import { canInstallAgain, isKeptInPlace } from '../../../shared/library'
import { isInstalled, useStore, type GameTab } from '../store'
import { t } from '../i18n'
import { genreList } from '../genres'

const REASON: Record<SaveBackup['reason'], string> = {
  manual: 'Manual',
  auto: 'After playing',
  'before-uninstall': 'Before uninstall',
  'before-restore': 'Before restore',
  'before-update': 'Before update'
}

export function GameDetail({ id, tab: initialTab }: { id: string; tab?: GameTab }) {
  const { game, navigate, settings, toast, checkUpdates, checkingUpdates } = useStore()
  const g = game(id)
  const [tab, setTab] = useState<GameTab>(initialTab ?? 'overview')
  const [backups, setBackups] = useState<SaveBackup[]>([])
  const [uninstallOpen, setUninstallOpen] = useState(false)
  const [installOpen, setInstallOpen] = useState(false)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [video, setVideo] = useState<string | null>(null)
  const [compact, setCompact] = useState(false)
  const [details, setDetails] = useState<{ refreshed?: MetadataCandidate } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const actionsRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLDivElement>(null)

  const reloadBackups = () => api.listSaveBackups(id).then(setBackups)
  useEffect(() => {
    reloadBackups()
  }, [id, g?.state.install.kind])
  useEffect(() => api.onEvent((e) => e.type === 'saves-changed' && e.id === id && reloadBackups()), [id])

  // Show a compact sticky action bar once the hero actions scroll out of view.
  useEffect(() => {
    const el = actionsRef.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setCompact(!e.isIntersecting), { root: document.querySelector('.content'), rootMargin: '-56px 0px 0px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [g != null])

  if (!g) return <div className="page-pad">{t('Game not found')}</div>
  const m = g.manifest
  const st = g.state
  const installed = isInstalled(g)
  const build = buildOf(g)
  // Added from disk without copying: the files are the user's, so the game can only leave the library.
  const keptInPlace = isKeptInPlace(st)

  const removeFromLibrary = async () => {
    try {
      await api.removeFromLibrary(id)
      toast(t(installed ? '«{title}» removed from the library, its files were not touched' : '«{title}» removed from the library', { title: m.title }))
      navigate({ page: 'library' })
    } catch (e) {
      toast(t('Could not remove «{title}»: {error}', { title: m.title, error: errorText(e) }))
    }
  }

  const goTab = (t: GameTab) => {
    setTab(t)
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const install = async (restore: boolean) => {
    setInstallOpen(false)
    try {
      await api.install(id, { restoreSaves: restore })
      toast(t(restore ? 'Installing «{title}», saves will be restored afterwards' : 'Installing «{title}»', { title: m.title }))
    } catch (e) {
      toast(t('Could not install «{title}»: {error}', { title: m.title, error: errorText(e) }))
    }
  }

  const onPrimaryInstall = () => {
    if (backups.length && settings?.saves.restoreOnInstall === 'ask') setInstallOpen(true)
    else install(settings?.saves.restoreOnInstall === 'always')
  }

  const refreshDetails = async () => {
    setRefreshing(true)
    try {
      const fresh = await api.refreshMetadata(id)
      if (fresh) setDetails({ refreshed: fresh })
      else toast(t('{source} no longer has this game: search again', { source: st.metadata?.sourceName ?? '' }))
    } catch (e) {
      toast(t('Could not update the details: {error}', { error: errorText(e) }))
    } finally {
      setRefreshing(false)
    }
  }

  const hide = () =>
    api.setHidden(id, true).then(() => {
      navigate({ page: 'library' })
      toast(t('«{title}» is hidden. Find it in Library → Hidden', { title: m.title }), {
        label: t('Undo'),
        run: () => void api.setHidden(id, false)
      })
    })

  const menu = [
    { label: t('Find game details…'), icon: <Sparkles size={16} />, onSelect: () => setDetails({}) },
    ...(st.metadata ? [{ label: t('Update details from {source}', { source: st.metadata.sourceName }), icon: <RefreshCw size={16} />, onSelect: refreshDetails }] : []),
    ...(installed && (st.manifestUrl !== 'local:' || st.link)
      ? [{ label: checkingUpdates ? t('Checking for updates…') : t('Check for updates'), icon: <CircleArrowUp size={16} />, disabled: checkingUpdates, onSelect: () => checkUpdates(id) }]
      : []),
    'sep' as const,
    { label: t('Open game folder'), icon: <FolderOpen size={16} />, disabled: !installed, onSelect: () => api.revealInFolder(id) },
    { label: t('Back up saves'), icon: <Save size={16} />, onSelect: () => goTab('saves') },
    'sep' as const,
    st.hidden
      ? { label: t('Show in library'), icon: <Eye size={16} />, onSelect: () => api.setHidden(id, false).then(() => toast(t('«{title}» is back in the library', { title: m.title }))) }
      : { label: t('Hide from library'), icon: <EyeOff size={16} />, onSelect: hide },
    {
      label: t('Uninstall…'),
      icon: <Trash2 size={16} />,
      danger: true,
      disabled: !installed || keptInPlace,
      hint: keptInPlace ? t('Added without copying: LaunchPlay does not delete the files in your folder') : undefined,
      onSelect: () => setUninstallOpen(true)
    },
    {
      label: t('Remove from library'),
      icon: <X size={16} />,
      danger: true,
      disabled: installed && !keptInPlace,
      hint: keptInPlace ? t('Removes only the library entry, the game files stay where they are') : undefined,
      onSelect: removeFromLibrary
    }
  ]

  const primary =
    st.install.kind === 'not-installed' && build ? (
      <button className="btn primary lg secondary-primary" onClick={onPrimaryInstall}>
        {t('Install')} {build.sizeBytes > 0 && <span className="btn-sub">{bytes(build.sizeBytes)}</span>}
      </button>
    ) : (
      <PrimaryAction game={g} />
    )

  return (
    <div className="detail" style={{ ['--tint' as string]: m.media.accentColor }}>
      <div className={`compact-bar ${compact ? 'show' : ''}`}>
        <img src={m.media.poster} alt="" />
        <div className="compact-title">{m.title}</div>
        <div className="compact-actions">
          <FavoriteButton game={g} variant="ghost" />
          <PrimaryAction game={g} size="sm" />
        </div>
      </div>

      <section className="detail-hero">
        <img className="hero-art" src={m.media.hero} alt="" />
        <div className="hero-shade detail-shade" />
        <div className="detail-head">
          <img className="detail-poster" src={m.media.poster} alt={m.title} />
          <div className="detail-info">
            <div className="eyebrow">{m.developer}</div>
            <h1 className="hero-title">{m.title}</h1>
            <p className="hero-tagline">{m.tagline}</p>
            <div className="hero-meta">
              {st.hidden && (
                <span className="hidden-mark">
                  <EyeOff size={12} /> {t('Hidden#status')}
                </span>
              )}
              {m.ageRating && <span className="rating">{m.ageRating}</span>}
              <SecurityBadge summary={gameSecurity(m)} size="md" label />
              <span>{genreList(m.genres)}</span>
              <span>{m.releaseDate?.slice(0, 4)}</span>
              {m.players && (
                <span>
                  <Users size={13} /> {m.players.max > 1 ? `1–${m.players.max}` : '1'}
                  {m.players.online ? ` · ${t('online')}` : ''}
                </span>
              )}
            </div>
            <div className="hero-actions" ref={actionsRef}>
              {primary}
              <UpdateButton game={g} />
              <FavoriteButton game={g} />
              <button className="icon-btn glass" title={t('Saves')} onClick={() => goTab('saves')}>
                <ArchiveRestore size={18} />
              </button>
              <Menu
                items={menu}
                align="left"
                trigger={(open) => (
                  <button className="icon-btn glass" title={t('More')} onClick={open}>
                    <MoreHorizontal size={18} />
                  </button>
                )}
              />
            </div>
            <RunNote game={g} />
          </div>
          <div className="detail-stats">
            <div className="stat">
              <Clock size={16} />
              <div>
                <div className="stat-value">{playtime(st.playtimeMinutes)}</div>
                <div className="stat-label">{t('played')}</div>
              </div>
            </div>
            <div className="stat">
              <Play size={16} />
              <div>
                <div className="stat-value">{st.lastPlayedAt ? relativeTime(st.lastPlayedAt) : '—'}</div>
                <div className="stat-label">{t('last played')}</div>
              </div>
            </div>
            <div className="stat">
              <HardDrive size={16} />
              <div>
                <div className="stat-value">{installed ? bytes((st.install as { sizeBytes: number }).sizeBytes) : '—'}</div>
                <div className="stat-label">{installed ? t('on disk') : st.install.kind === 'installing' && st.install.from ? t('Updating…') : t('not installed')}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="detail-body">
        <div className="tabs" ref={tabsRef}>
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'overview', label: t('Overview') },
              { value: 'media', label: `${t('Media')} · ${m.media.screenshots.length + (m.media.videos?.length ?? 0)}` },
              { value: 'saves', label: `${t('Saves')}${backups.length ? ` · ${backups.length}` : ''}` },
              { value: 'files', label: t('Files') }
            ]}
          />
        </div>

        {tab === 'overview' && (
          <div className="overview">
            <div className="overview-main">
              <Markdown className="description" source={m.description} />
              <div className="shots-strip">
                {m.media.screenshots.slice(0, 3).map((s) => (
                  <img key={s} src={s} alt="" onClick={() => setLightbox(s)} />
                ))}
              </div>
              {m.tags && (
                <div className="chips">
                  {m.tags.map((t) => (
                    <span key={t} className="chip static">
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <aside className="info-card">
              <Info label={t('Developer')} value={m.developer} />
              {m.publisher && <Info label={t('Publisher')} value={m.publisher} />}
              <Info label={t('Release date')} value={date(m.releaseDate)} />
              <Info label={t('Genres')} value={genreList(m.genres, ', ')} />
              <Info
                label={t('Version')}
                value={
                  st.install.kind === 'update-available'
                    ? `${st.install.version} → ${st.install.latest}`
                    : installed
                      ? (st.install as { version: string }).version
                      : (build?.version ?? '—')
                }
              />
              <Info label={t('Size')} value={build?.sizeBytes ? bytes(build.sizeBytes) : '—'} />
              <Info
                label={t('Source')}
                value={settings?.catalogs.find((c) => c.id === st.catalogId)?.name ?? (st.link ? t('By link: {place}', { place: linkPlace(st.link.url) }) : st.importedFrom ? t('From disk') : t('Manual'))}
              />
              {st.metadata && (
                <div className="info-row">
                  <span>{t('Details from')}</span>
                  <b className="meta-link">
                    {st.metadata.url ? (
                      <a href={st.metadata.url} target="_blank" rel="noreferrer">
                        {st.metadata.sourceName}
                      </a>
                    ) : (
                      st.metadata.sourceName
                    )}
                    <button className="icon-btn ghost xs" title={t('Update details from {source}', { source: st.metadata.sourceName })} disabled={refreshing} onClick={refreshDetails}>
                      <RefreshCw size={13} className={refreshing ? 'spin' : ''} />
                    </button>
                  </b>
                </div>
              )}
              {m.website && (
                <a className="link-row" href={m.website} target="_blank" rel="noreferrer">
                  <Globe size={14} /> {t('Website')}
                </a>
              )}
            </aside>
          </div>
        )}

        {tab === 'media' && (
          <div className="media-grid">
            {m.media.videos?.map((v) => (
              <div key={v.url} className="media-item video" title={v.title} onClick={() => setVideo(v.url)}>
                {v.thumbnail ? <img src={v.thumbnail} alt="" /> : <div className="video-blank" />}
                <div className="play-overlay">
                  <Play size={28} fill="currentColor" />
                </div>
                <span className="media-label">{v.title}</span>
              </div>
            ))}
            {m.media.screenshots.map((s) => (
              <div key={s} className="media-item" onClick={() => setLightbox(s)}>
                <img src={s} alt="" />
              </div>
            ))}
          </div>
        )}

        {tab === 'saves' && <SavesTab game={g} backups={backups} reload={reloadBackups} />}

        {tab === 'files' && (
          <div className="settings-list">
            <div className="settings-group">
              <Row label={t('Status')} value={installed ? t('Installed#status') : st.install.kind === 'installing' ? t('Installing') : t('Not installed')} />
              {installed && <Row label={t('Folder')} value={<code>{(st.install as { path: string }).path}</code>} />}
              {installed && <Row label={t('Installed on')} value={date((st.install as { installedAt: string }).installedAt)} />}
              {build && <Row label={t('Executable')} value={<code>{build.executable}</code>} />}
              <Row
                label={t('Manifest')}
                value={<code className="wrap">{st.manifestUrl === 'local:' ? `games/${m.id}/manifest.json (${t('created on import')})` : st.manifestUrl}</code>}
              />
              {st.importedFrom && <Row label={t('Added from disk')} value={<code className="wrap">{st.importedFrom.path}</code>} />}
              <Row label={t('Builds')} value={m.builds.length ? m.builds.map((b) => `${platformName(b.platform)} ${b.version}`).join(' · ') : t('none')} />
              {g.run?.ok && !installed && <Row label={t('Will run through')} value={t(g.run.pluginName)} />}
              <Row label={t('Added to library')} value={date(st.addedAt)} />
              <Row
                label={t('Game details')}
                value={
                  st.metadata ? (
                    <span className="meta-files-row">
                      {t('{source}, updated {date}', { source: st.metadata.sourceName, date: date(st.metadata.fetchedAt) })}
                      <button className="link small" disabled={refreshing} onClick={refreshDetails}>
                        {t('Refresh#details')}
                      </button>
                      <button className="link small" onClick={() => api.unlinkMetadata(id)}>
                        {t('Unlink')}
                      </button>
                    </span>
                  ) : (
                    <button className="link small" onClick={() => setDetails({})}>
                      {t('Find game details…')}
                    </button>
                  )
                }
              />
            </div>
          </div>
        )}
      </div>

      {lightbox && (
        <div className="lightbox" onClick={() => setLightbox(null)}>
          <img src={lightbox} alt="" />
        </div>
      )}

      {video && (
        <div className="lightbox" onClick={() => setVideo(null)}>
          <video src={video} controls autoPlay onClick={(e) => e.stopPropagation()} />
        </div>
      )}

      {details && <MetadataModal game={g} refreshed={details.refreshed} onClose={() => setDetails(null)} />}

      {uninstallOpen && <UninstallModal game={g} onClose={() => setUninstallOpen(false)} onDone={reloadBackups} />}

      {installOpen && (
        <Modal
          title={t('Install «{title}»', { title: m.title })}
          onClose={() => setInstallOpen(false)}
          actions={
            <>
              <button className="btn" onClick={() => install(false)}>
                {t('Start fresh')}
              </button>
              <button className="btn primary" onClick={() => install(true)}>
                {t('Restore saves')}
              </button>
            </>
          }
        >
          <p>
            {t('Found a save backup from')} <b>{dateTime(backups[0].createdAt)}</b>
            {backups[0].gameVersion && <> ({t('version {version}', { version: backups[0].gameVersion })})</>}. {t('Restore it after installing?')}
          </p>
        </Modal>
      )}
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

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-label">{label}</div>
      <div className="settings-value">{value}</div>
    </div>
  )
}

function SavesTab({ game, backups, reload }: { game: LibraryGame; backups: SaveBackup[]; reload(): void }) {
  const { toast, settings, updateSettings } = useStore()
  const [busy, setBusy] = useState(false)
  const [locations, setLocations] = useState<string[]>([])
  const id = game.manifest.id
  useEffect(() => {
    api.saveLocations(id).then(setLocations, () => setLocations([]))
  }, [id, game.state.install.kind])
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await action()
      toast(done)
    } catch (e) {
      toast(errorText(e))
    } finally {
      setBusy(false)
      reload()
    }
  }

  return (
    <div className="saves">
      <div className="saves-head">
        <div>
          <h3>{t('Save backups')}</h3>
          <p className="muted">
            {t('Kept apart from the game, so they survive uninstalling and reinstalling.')}
            {locations.length === 0 && ` ${t('The game manifest does not say where its saves are.')}`}
          </p>
          {locations.map((l) => (
            <button key={l} className="link save-location" title={t('Show in file manager')} onClick={() => api.revealPath(l)}>
              <FolderOpen size={13} /> <code>{l}</code>
            </button>
          ))}
        </div>
        <button className="btn primary" disabled={busy || locations.length === 0} onClick={() => run(() => api.backupSaves(id), t('Backup created'))}>
          <Save size={16} /> {busy ? t('Copying…') : t('Back up now')}
        </button>
      </div>

      {backups.length === 0 ? (
        <div className="empty small">{t('No backups yet.')}</div>
      ) : (
        <div className="backup-list">
          {backups.map((b, i) => (
            <div key={b.id} className="backup">
              <div className="backup-icon">
                <ArchiveRestore size={18} />
              </div>
              <div className="backup-main">
                <div className="backup-title">
                  {dateTime(b.createdAt)} {i === 0 && <span className="badge accent">{t('latest')}</span>}
                </div>
                <div className="backup-sub">
                  {t(REASON[b.reason])} · {t('{count} files', { count: b.fileCount })} · {bytes(b.sizeBytes)}
                  {b.gameVersion && ` · ${t('version {version}', { version: b.gameVersion })}`}
                  {b.note && ` · ${b.note}`}
                </div>
              </div>
              <button
                className="btn sm"
                disabled={busy}
                onClick={() => run(() => api.restoreSaves(id, b.id), t('Saves restored. The previous saves are kept in a separate backup.'))}
              >
                {t('Restore')}
              </button>
              <button
                className="icon-btn ghost"
                title={t('Delete backup')}
                disabled={busy}
                onClick={() => run(() => api.deleteSaveBackup(id, b.id), t('Backup deleted'))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {settings && (
        <div className="settings-group compact">
          <div className="settings-row">
            <div className="settings-label">{t('Back up saves after every session')}</div>
            <Toggle
              checked={settings.saves.autoBackupAfterSession}
              onChange={(v) => updateSettings({ saves: { ...settings.saves, autoBackupAfterSession: v } })}
            />
          </div>
          <div className="settings-row">
            <div className="settings-label">{t('Back up saves before uninstalling')}</div>
            <Toggle
              checked={settings.saves.backupBeforeUninstall}
              onChange={(v) => updateSettings({ saves: { ...settings.saves, backupBeforeUninstall: v } })}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function UninstallModal({ game, onClose, onDone }: { game: LibraryGame; onClose(): void; onDone(): void }) {
  const { settings, toast, navigate } = useStore()
  // A plain copy (folder, executable, .app added without installer files) has nothing to install
  // again from, so by default uninstalling it also removes it from the library.
  const plainCopy = !canInstallAgain(game.state)
  const [keep, setKeep] = useState(settings?.saves.backupBeforeUninstall ?? true)
  const [stay, setStay] = useState(!plainCopy)
  const [busy, setBusy] = useState(false)
  const size = (game.state.install as { sizeBytes?: number }).sizeBytes ?? 0
  return (
    <Modal
      title={t('Uninstall «{title}»?', { title: game.manifest.title })}
      onClose={onClose}
      actions={
        <>
          <button className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button
            className="btn danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await api.uninstall(game.manifest.id, { backupSaves: keep })
                if (!stay) await api.removeFromLibrary(game.manifest.id)
                toast(keep ? t('Game uninstalled, saves backed up') : t('Game uninstalled'))
                if (!stay) return navigate({ page: 'library' })
                onDone()
                onClose()
              } catch (e) {
                setBusy(false)
                toast(t('Could not uninstall: {error}', { error: errorText(e) }))
              }
            }}
          >
            {busy ? t('Uninstalling…') : t('Uninstall')}
          </button>
        </>
      }
    >
      <p>
        {plainCopy
          ? t('The copy of the game in the library folder is deleted, freeing {size}. The files you added it from are not touched.', { size: bytes(size) })
          : t('The game files are deleted from disk, freeing {size}.', { size: bytes(size) })}
      </p>
      <label className="check-row">
        <Toggle checked={stay} onChange={setStay} />
        <div>
          <b>{t('Keep in the library')}</b>
          <div className="muted">
            {!stay
              ? t('The game, its playtime and details are removed from the library too.')
              : plainCopy
                ? t('It was added without installer files: add the game files again to play, they go back to this entry.')
                : t('Only the game files are deleted: the game can be installed again.')}
          </div>
        </div>
      </label>
      <label className="check-row">
        <Toggle checked={keep} onChange={setKeep} />
        <div>
          <b>{t('Back up the saves')}</b>
          <div className="muted">{plainCopy ? t('They can be restored when you add the game again.') : t('They can be restored when you install the game again.')}</div>
        </div>
      </label>
    </Modal>
  )
}

/** Where a game added by link lives, short: the host, the GitHub repository, or "local file". */
function linkPlace(link: string): string {
  try {
    const u = new URL(link)
    if (u.protocol === 'file:') return t('local file')
    if (u.protocol === 'github:') return u.pathname.split('@')[0]
    return u.host === 'raw.githubusercontent.com' ? u.pathname.split('/').slice(1, 3).join('/') : u.host
  } catch {
    // owner/repo[/path][@ref]
    return link.split('@')[0].split('/').slice(0, 2).join('/')
  }
}
