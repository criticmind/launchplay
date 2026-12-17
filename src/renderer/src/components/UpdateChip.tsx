import { CircleArrowUp, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useStore } from '../store'
import { t } from '../i18n'

/** Sidebar block shown while a newer LaunchPlay is available: its version, then download progress. */
export function UpdateChip() {
  const { update, route, navigate } = useStore()
  const latest = update?.latest
  if (!update || !latest) return null
  const phase = update.phase
  const active = route.page === 'update'

  let icon = <CircleArrowUp size={16} />
  let title = t('New version {version}', { version: latest.version })
  let sub: string | null = t('See what’s new')
  let progress: number | null = null
  if (phase.kind === 'downloading') {
    title = t('Updating to {version}', { version: latest.version })
    sub = null
    progress = phase.progress
  } else if (phase.kind === 'installing') {
    icon = <LoaderCircle size={16} className="spin" />
    title = t('Installing {version}…', { version: latest.version })
    sub = t('LaunchPlay will restart')
  } else if (phase.kind === 'error' && phase.during === 'install') {
    icon = <TriangleAlert size={16} />
    sub = t('Update failed')
  }

  return (
    <button className={`download-chip update-chip ${active ? 'active' : ''} ${phase.kind === 'error' && phase.during === 'install' ? 'failed' : ''}`} onClick={() => navigate({ page: 'update' })}>
      {icon}
      <div className="download-info">
        <div className="download-title">{title}</div>
        {progress !== null ? (
          <div className="progress thin">
            <div style={{ width: `${progress * 100}%` }} />
          </div>
        ) : phase.kind === 'installing' ? (
          <div className="progress thin indeterminate">
            <div />
          </div>
        ) : null}
        {sub && <div className="update-sub">{sub}</div>}
      </div>
      {progress !== null && <span className="download-pct">{Math.round(progress * 100)}%</span>}
    </button>
  )
}
