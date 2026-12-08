import {
  ArchiveRestore,
  Clock,
  EyeOff,
  FolderOpen,
  Globe,
  HardDrive,
  MoreHorizontal,
  Play,
  Save,
  Trash2,
  Users,
  X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { LibraryGame, SaveBackup } from '../../../shared/types'
import { api, errorText } from '../api'
import { FavoriteButton, PrimaryAction, UpdateButton } from '../components/GameActions'
import { Menu, Modal, Segmented, Toggle } from '../components/ui'
import { bytes, date, dateTime, playtime, relativeTime } from '../format'
import { buildOf } from '../platform'
import { isInstalled, useStore, type GameTab } from '../store'

const REASON: Record<SaveBackup['reason'], string> = {
  manual: 'Вручную',
  auto: 'После игры',
  'before-uninstall': 'Перед удалением',
  'before-restore': 'Перед восстановлением'
}

export function GameDetail({ id, tab: initialTab }: { id: string; tab?: GameTab }) {
  const { game, navigate, settings, toast } = useStore()
  const g = game(id)
  const [tab, setTab] = useState<GameTab>(initialTab ?? 'overview')
  const [backups, setBackups] = useState<SaveBackup[]>([])
  const [uninstallOpen, setUninstallOpen] = useState(false)
  const [installOpen, setInstallOpen] = useState(false)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [video, setVideo] = useState<string | null>(null)
  const [compact, setCompact] = useState(false)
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

  if (!g) return <div className="page-pad">Игра не найдена</div>
  const m = g.manifest
  const st = g.state
  const installed = isInstalled(g)
  const build = buildOf(g)

  const goTab = (t: GameTab) => {
    setTab(t)
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const install = async (restore: boolean) => {
    setInstallOpen(false)
    try {
      await api.install(id, { restoreSaves: restore })
      toast(restore ? `Установка «${m.title}»: сохранения будут восстановлены после установки` : `Установка «${m.title}» началась`)
    } catch (e) {
      toast(`Не удалось установить «${m.title}»: ${errorText(e)}`)
    }
  }

  const onPrimaryInstall = () => {
    if (backups.length && settings?.saves.restoreOnInstall === 'ask') setInstallOpen(true)
    else install(settings?.saves.restoreOnInstall === 'always')
  }

  const menu = [
    { label: 'Открыть папку игры', icon: <FolderOpen size={16} />, disabled: !installed, onSelect: () => api.revealInFolder(id) },
    { label: 'Резервная копия сохранений', icon: <Save size={16} />, onSelect: () => goTab('saves') },
    'sep' as const,
    { label: 'Скрыть из библиотеки', icon: <EyeOff size={16} />, onSelect: () => api.setHidden(id, true).then(() => navigate({ page: 'library' })) },
    { label: 'Удалить игру…', icon: <Trash2 size={16} />, danger: true, disabled: !installed, onSelect: () => setUninstallOpen(true) },
    {
      label: 'Убрать из библиотеки',
      icon: <X size={16} />,
      danger: true,
      disabled: installed,
      onSelect: () => api.removeFromLibrary(id).then(() => navigate({ page: 'library' }))
    }
  ]

  const primary =
    st.install.kind === 'not-installed' && build ? (
      <button className="btn primary lg secondary-primary" onClick={onPrimaryInstall}>
        Установить {build.sizeBytes > 0 && <span className="btn-sub">{bytes(build.sizeBytes)}</span>}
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
              {m.ageRating && <span className="rating">{m.ageRating}</span>}
              <span>{m.genres.join(' · ')}</span>
              <span>{m.releaseDate?.slice(0, 4)}</span>
              {m.players && (
                <span>
                  <Users size={13} /> {m.players.max > 1 ? `1–${m.players.max}` : '1'}
                  {m.players.online ? ' · онлайн' : ''}
                </span>
              )}
            </div>
            <div className="hero-actions" ref={actionsRef}>
              {primary}
              <UpdateButton game={g} />
              <FavoriteButton game={g} />
              <button className="icon-btn glass" title="Сохранения" onClick={() => goTab('saves')}>
                <ArchiveRestore size={18} />
              </button>
              <Menu
                items={menu}
                align="left"
                trigger={(open) => (
                  <button className="icon-btn glass" title="Ещё" onClick={open}>
                    <MoreHorizontal size={18} />
                  </button>
                )}
              />
            </div>
          </div>
          <div className="detail-stats">
            <div className="stat">
              <Clock size={16} />
              <div>
                <div className="stat-value">{playtime(st.playtimeMinutes)}</div>
                <div className="stat-label">в игре</div>
              </div>
            </div>
            <div className="stat">
              <Play size={16} />
              <div>
                <div className="stat-value">{st.lastPlayedAt ? relativeTime(st.lastPlayedAt) : '—'}</div>
                <div className="stat-label">последний запуск</div>
              </div>
            </div>
            <div className="stat">
              <HardDrive size={16} />
              <div>
                <div className="stat-value">{installed ? bytes((st.install as { sizeBytes: number }).sizeBytes) : '—'}</div>
                <div className="stat-label">{installed ? 'на диске' : 'не установлена'}</div>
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
              { value: 'overview', label: 'Обзор' },
              { value: 'media', label: `Медиа · ${m.media.screenshots.length + (m.media.videos?.length ?? 0)}` },
              { value: 'saves', label: `Сохранения${backups.length ? ` · ${backups.length}` : ''}` },
              { value: 'files', label: 'Файлы' }
            ]}
          />
        </div>

        {tab === 'overview' && (
          <div className="overview">
            <div className="overview-main">
              <p className="description">{m.description}</p>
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
              <Info label="Разработчик" value={m.developer} />
              {m.publisher && <Info label="Издатель" value={m.publisher} />}
              <Info label="Дата выхода" value={date(m.releaseDate)} />
              <Info label="Жанры" value={m.genres.join(', ')} />
              <Info label="Версия" value={installed ? (st.install as { version: string }).version : (build?.version ?? '—')} />
              <Info label="Размер" value={build?.sizeBytes ? bytes(build.sizeBytes) : '—'} />
              <Info label="Источник" value={settings?.catalogs.find((c) => c.id === st.catalogId)?.name ?? (st.importedFrom ? 'С диска' : 'Вручную')} />
              {m.website && (
                <a className="link-row" href={m.website} target="_blank" rel="noreferrer">
                  <Globe size={14} /> Сайт игры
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
              <Row label="Состояние" value={installed ? 'Установлена' : st.install.kind === 'installing' ? 'Устанавливается' : 'Не установлена'} />
              {installed && <Row label="Папка" value={<code>{(st.install as { path: string }).path}</code>} />}
              {installed && <Row label="Установлена" value={date((st.install as { installedAt: string }).installedAt)} />}
              {build && <Row label="Исполняемый файл" value={<code>{build.executable}</code>} />}
              <Row
                label="Манифест"
                value={<code className="wrap">{st.manifestUrl === 'local:' ? `games/${m.id}/manifest.json (создан при импорте)` : st.manifestUrl}</code>}
              />
              {st.importedFrom && <Row label="Добавлена с диска" value={<code className="wrap">{st.importedFrom.path}</code>} />}
              <Row label="Сборки" value={m.builds.length ? m.builds.map((b) => `${b.platform} ${b.version}`).join(' · ') : 'нет'} />
              <Row label="Добавлена в библиотеку" value={date(st.addedAt)} />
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

      {uninstallOpen && <UninstallModal game={g} onClose={() => setUninstallOpen(false)} onDone={reloadBackups} />}

      {installOpen && (
        <Modal
          title={`Установить «${m.title}»`}
          onClose={() => setInstallOpen(false)}
          actions={
            <>
              <button className="btn" onClick={() => install(false)}>
                Начать заново
              </button>
              <button className="btn primary" onClick={() => install(true)}>
                Восстановить сохранения
              </button>
            </>
          }
        >
          <p>
            Найдена резервная копия сохранений от <b>{dateTime(backups[0].createdAt)}</b>
            {backups[0].gameVersion && <> (версия {backups[0].gameVersion})</>}. Восстановить её после установки?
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
          <h3>Резервные копии сохранений</h3>
          <p className="muted">
            Хранятся отдельно от игры, поэтому переживут удаление и переустановку.
            {locations.length === 0 && ' В манифесте игры не указано, где лежат сохранения.'}
          </p>
          {locations.map((l) => (
            <button key={l} className="link save-location" title="Показать в файловом менеджере" onClick={() => api.revealPath(l)}>
              <FolderOpen size={13} /> <code>{l}</code>
            </button>
          ))}
        </div>
        <button className="btn primary" disabled={busy || locations.length === 0} onClick={() => run(() => api.backupSaves(id), 'Резервная копия создана')}>
          <Save size={16} /> {busy ? 'Копируем…' : 'Создать копию'}
        </button>
      </div>

      {backups.length === 0 ? (
        <div className="empty small">Резервных копий пока нет.</div>
      ) : (
        <div className="backup-list">
          {backups.map((b, i) => (
            <div key={b.id} className="backup">
              <div className="backup-icon">
                <ArchiveRestore size={18} />
              </div>
              <div className="backup-main">
                <div className="backup-title">
                  {dateTime(b.createdAt)} {i === 0 && <span className="badge accent">последняя</span>}
                </div>
                <div className="backup-sub">
                  {REASON[b.reason]} · {b.fileCount} файлов · {bytes(b.sizeBytes)}
                  {b.gameVersion && ` · версия ${b.gameVersion}`}
                  {b.note && ` · ${b.note}`}
                </div>
              </div>
              <button
                className="btn sm"
                disabled={busy}
                onClick={() => run(() => api.restoreSaves(id, b.id), 'Сохранения восстановлены. Прежние сохранения лежат в отдельной копии.')}
              >
                Восстановить
              </button>
              <button
                className="icon-btn ghost"
                title="Удалить копию"
                disabled={busy}
                onClick={() => run(() => api.deleteSaveBackup(id, b.id), 'Копия удалена')}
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
            <div className="settings-label">Копировать сохранения после каждой игры</div>
            <Toggle
              checked={settings.saves.autoBackupAfterSession}
              onChange={(v) => updateSettings({ saves: { ...settings.saves, autoBackupAfterSession: v } })}
            />
          </div>
          <div className="settings-row">
            <div className="settings-label">Копировать сохранения перед удалением игры</div>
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
  const { settings, toast } = useStore()
  const [keep, setKeep] = useState(settings?.saves.backupBeforeUninstall ?? true)
  const [busy, setBusy] = useState(false)
  const size = (game.state.install as { sizeBytes?: number }).sizeBytes ?? 0
  return (
    <Modal
      title={`Удалить «${game.manifest.title}»?`}
      onClose={onClose}
      actions={
        <>
          <button className="btn" onClick={onClose}>
            Отмена
          </button>
          <button
            className="btn danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await api.uninstall(game.manifest.id, { backupSaves: keep })
                toast(keep ? 'Игра удалена, сохранения сохранены' : 'Игра удалена')
                onDone()
                onClose()
              } catch (e) {
                setBusy(false)
                toast(`Не удалось удалить: ${errorText(e)}`)
              }
            }}
          >
            {busy ? 'Удаляем…' : 'Удалить'}
          </button>
        </>
      }
    >
      <p>Файлы игры будут удалены с диска, освободится {bytes(size)}. Игра останется в библиотеке, её можно установить снова.</p>
      <label className="check-row">
        <Toggle checked={keep} onChange={setKeep} />
        <div>
          <b>Сохранить резервную копию сохранений</b>
          <div className="muted">При повторной установке их можно будет восстановить.</div>
        </div>
      </label>
    </Modal>
  )
}
