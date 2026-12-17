import { CircleArrowUp, CircleCheck, ExternalLink, LoaderCircle, RefreshCw, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import type { ManualReason, UpdateStatus } from '../../../shared/updates'
import { Markdown } from '../components/Markdown'
import { api, errorText } from '../api'
import { bytes, date, relativeTime } from '../format'
import { useStore } from '../store'
import { t } from '../i18n'

function manualHint(reason: ManualReason): string {
  switch (reason) {
    case 'dev':
      return t('This copy runs from the source code: update it with git pull.')
    case 'not-writable':
      return t('LaunchPlay cannot replace itself in this folder. On a Mac, move LaunchPlay to Applications first, or download the new version from GitHub.')
    case 'no-asset':
      return t('This copy of LaunchPlay cannot update itself. Download the new version from GitHub.')
  }
}

/** "Check for updates" with the result of the last check; used here and in Settings. */
export function CheckForUpdates({ update }: { update: UpdateStatus }) {
  const checking = update.phase.kind === 'checking'
  return (
    <button className="btn sm" disabled={checking || update.phase.kind === 'downloading' || update.phase.kind === 'installing'} onClick={() => api.checkForUpdates()}>
      {checking ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} {checking ? t('Checking…') : t('Check for updates')}
    </button>
  )
}

export function lastCheckText(update: UpdateStatus): string {
  if (update.phase.kind === 'error' && update.phase.during === 'check') return t('Could not check for updates: {error}', { error: update.phase.message })
  if (!update.lastCheckedAt) return t('Not checked yet')
  return t('Checked {when}', { when: relativeTime(update.lastCheckedAt) })
}

/** A new version of LaunchPlay: what changed, the update button and its progress. */
export function UpdatePage() {
  const { update, toast } = useStore()
  const [starting, setStarting] = useState(false)
  if (!update) return null
  const latest = update.latest

  if (!latest) {
    return (
      <div className="page-pad update-page">
        <div className="page-head">
          <h1>{t('Updates')}</h1>
        </div>
        <div className="update-current">
          <CircleCheck size={40} />
          <div>
            <h2>{t('LaunchPlay {version} is up to date', { version: update.currentVersion })}</h2>
            <p className="muted">{lastCheckText(update)}</p>
          </div>
          <CheckForUpdates update={update} />
        </div>
      </div>
    )
  }

  const phase = update.phase
  const install = update.install
  const busy = starting || phase.kind === 'downloading' || phase.kind === 'installing'

  async function start() {
    setStarting(true)
    try {
      await api.installUpdate()
    } catch (e) {
      toast(t('Could not update LaunchPlay: {error}', { error: errorText(e) }))
    } finally {
      setStarting(false)
    }
  }

  let action
  if (phase.kind === 'downloading') {
    action = (
      <div className="update-progress">
        <div className="update-progress-head">
          <span>{t('Downloading…')}</span>
          <span className="muted">
            {Math.round(phase.progress * 100)}% · {t('{done} of {total}', { done: bytes(phase.receivedBytes), total: bytes(phase.totalBytes) })}
          </span>
        </div>
        <div className="progress">
          <div style={{ width: `${phase.progress * 100}%` }} />
        </div>
      </div>
    )
  } else if (phase.kind === 'installing') {
    action = (
      <div className="update-progress">
        <div className="update-progress-head">
          <span>
            <LoaderCircle size={15} className="spin" /> {t('Installing…')}
          </span>
          <span className="muted">{t('LaunchPlay will restart by itself')}</span>
        </div>
        <div className="progress indeterminate">
          <div />
        </div>
      </div>
    )
  } else if (install?.mode === 'manual') {
    action = (
      <a className="btn primary lg" href={latest.url} target="_blank" rel="noreferrer">
        <ExternalLink size={18} /> {t('Download from GitHub')}
      </a>
    )
  } else {
    action = (
      <button className="btn primary lg" disabled={busy} onClick={start}>
        <CircleArrowUp size={18} /> {phase.kind === 'error' && phase.during === 'install' ? t('Try again') : t('Update now')}
      </button>
    )
  }

  return (
    <div className="page-pad update-page">
      <div className="update-hero">
        <div className="update-hero-text">
          <div className="update-eyebrow">{t('New version of LaunchPlay')}</div>
          <h1>
            {latest.name}
            {latest.prerelease && <span className="pill">{t('beta')}</span>}
          </h1>
          <div className="update-meta">
            {t('Version {version}', { version: latest.version })}
            {latest.publishedAt && <> · {date(latest.publishedAt)}</>}
            {' · '}
            {t('you have {version}', { version: update.currentVersion })}
            {install?.mode === 'auto' && <> · {bytes(install.asset.size)}</>}
          </div>
        </div>
        <div className="update-action">{action}</div>
      </div>

      {install?.mode === 'manual' && <p className="update-note">{manualHint(install.reason)}</p>}
      {phase.kind === 'error' && phase.during === 'install' && (
        <p className="update-note error">
          <TriangleAlert size={15} /> {t('Could not update LaunchPlay: {error}', { error: phase.message })}
        </p>
      )}

      <div className="update-notes-head">
        <h2 className="section-title">{t('What’s new')}</h2>
        <a className="btn sm" href={latest.url} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> {t('Open on GitHub')}
        </a>
      </div>
      <div className="release-notes">{latest.notes.trim() ? <Markdown source={latest.notes} /> : <p className="muted">{t('No description for this release.')}</p>}</div>

      <div className="update-foot">
        <span className="muted">{lastCheckText(update)}</span>
        <CheckForUpdates update={update} />
      </div>
    </div>
  )
}
