import { FolderOpen, Monitor, Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import type { AppSettings } from '../../../shared/types'
import { Segmented, Toggle } from '../components/ui'
import { relativeTime } from '../format'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'

function Group({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="settings-section">
      <h2>{title}</h2>
      <div className="settings-group">{children}</div>
      {note && <p className="settings-note">{note}</p>}
    </section>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-label">
        {label}
        {hint && <div className="settings-hint">{hint}</div>}
      </div>
      <div className="settings-value">{children}</div>
    </div>
  )
}

export function SettingsPage() {
  const { settings, updateSettings, setTheme, navigate, toast } = useStore()
  if (!settings) return null
  const set = <K extends keyof AppSettings>(k: K, patch: Partial<AppSettings[K]>) =>
    updateSettings({ [k]: { ...(settings[k] as object), ...patch } } as Partial<AppSettings>)

  return (
    <div className="page-pad settings">
      <div className="page-head">
        <h1>{t('Settings')}</h1>
      </div>

      <Group title={t('Appearance')}>
        <Row label={t('Theme')} hint={t('Follows the system theme by default')}>
          <Segmented
            value={settings.theme}
            onChange={setTheme}
            options={[
              { value: 'system', label: <><Monitor size={14} /> {t('System')}</> },
              { value: 'light', label: <><Sun size={14} /> {t('Light')}</> },
              { value: 'dark', label: <><Moon size={14} /> {t('Dark')}</> }
            ]}
          />
        </Row>
        <Row label={t('Language')}>
          <select className="native" value={settings.language} onChange={(e) => updateSettings({ language: e.target.value as 'ru' | 'en' })}>
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </Row>
      </Group>

      <Group title={t('Storage')} note={t('The data folder holds manifests, posters, screenshots and save backups. Games are installed into the library folder.')}>
        <Row label={t('Library folder')} hint={t('Where games are installed')}>
          <code>{settings.libraryPath}</code>
          <button
            className="btn sm"
            onClick={async () => {
              const dir = await api.pickFolder(t('Library folder'))
              if (!dir) return
              await updateSettings({ libraryPath: dir })
              toast(t('New games will be installed into this folder'))
            }}
          >
            <FolderOpen size={14} /> {t('Change')}
          </button>
        </Row>
        <Row label={t('Data folder')} hint={t('Metadata, media and saves')}>
          <code>{settings.dataPath}</code>
          <button className="btn sm" onClick={() => api.revealPath(settings.dataPath)}>
            <FolderOpen size={14} /> {t('Open')}
          </button>
        </Row>
      </Group>

      <Group title={t('Game saves')}>
        <Row label={t('Back up saves before uninstalling')}>
          <Toggle checked={settings.saves.backupBeforeUninstall} onChange={(v) => set('saves', { backupBeforeUninstall: v })} />
        </Row>
        <Row label={t('Back up saves after every session')}>
          <Toggle checked={settings.saves.autoBackupAfterSession} onChange={(v) => set('saves', { autoBackupAfterSession: v })} />
        </Row>
        <Row label={t('Restore when installing')}>
          <Segmented
            size="sm"
            value={settings.saves.restoreOnInstall}
            onChange={(v) => set('saves', { restoreOnInstall: v })}
            options={[
              { value: 'ask', label: t('Ask') },
              { value: 'always', label: t('Always') },
              { value: 'never', label: t('Never') }
            ]}
          />
        </Row>
        <Row label={t('Backups kept per game')}>
          <select className="native" value={settings.saves.keepBackups} onChange={(e) => set('saves', { keepBackups: Number(e.target.value) })}>
            {[3, 5, 10, 20, 50].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Row>
      </Group>

      <Group title={t('Launching')}>
        <Row label={t('Minimize LaunchPlay while a game runs')}>
          <Toggle checked={settings.launch.minimizeOnLaunch} onChange={(v) => set('launch', { minimizeOnLaunch: v })} />
        </Row>
        <Row label={t('Open at login')}>
          <Toggle checked={settings.launch.startAtLogin} onChange={(v) => set('launch', { startAtLogin: v })} />
        </Row>
      </Group>

      <Group title={t('Downloads')}>
        <Row label={t('Parallel downloads')}>
          <select className="native" value={settings.downloads.maxConcurrent} onChange={(e) => set('downloads', { maxConcurrent: Number(e.target.value) })}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Row>
        <Row label={t('Speed limit')}>
          <select
            className="native"
            value={settings.downloads.limitKbps ?? 0}
            onChange={(e) => set('downloads', { limitKbps: Number(e.target.value) || null })}
          >
            <option value={0}>{t('No limit')}</option>
            <option value={1024}>{t('{n} MB/s', { n: 1 })}</option>
            <option value={5120}>{t('{n} MB/s', { n: 5 })}</option>
            <option value={20480}>{t('{n} MB/s', { n: 20 })}</option>
          </select>
        </Row>
      </Group>

      <Group title={t('Catalogs')}>
        {settings.catalogs.map((c) => (
          <Row key={c.id} label={c.name} hint={`${t('{count} games', { count: c.gameCount })} · ${t('updated {when}', { when: relativeTime(c.lastSyncedAt) })}`}>
            <code className="ellipsis">{c.url}</code>
          </Row>
        ))}
        <Row label="">
          <button className="btn sm" onClick={() => navigate({ page: 'catalogs' })}>
            {t('Manage catalogs')}
          </button>
        </Row>
      </Group>

      <Group title={t('Friends')} note={t('Direct, serverless connections to friends are coming in a later version.')}>
        <Row label={t('Name shown to friends')}>
          <input className="native" value={settings.social.displayName} onChange={(e) => set('social', { displayName: e.target.value })} />
        </Row>
        <Row label={t('Show my library to friends')}>
          <Toggle checked={settings.social.shareLibraryWithFriends} onChange={() => {}} disabled />
        </Row>
      </Group>

      <p className="about">LaunchPlay {__APP_VERSION__}</p>
    </div>
  )
}
