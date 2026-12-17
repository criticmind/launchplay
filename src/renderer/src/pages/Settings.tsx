import { ChevronRight, CircleArrowUp, FolderOpen, Monitor, Moon, Plus, Puzzle, RefreshCw, Sun } from 'lucide-react'
import { LANGUAGE_NAMES, UI_LANGUAGES, type LanguagePreference } from '../../../shared/languages'
import type { AppSettings } from '../../../shared/types'
import { Group, Row } from '../components/SettingsForm'
import { Segmented, Toggle } from '../components/ui'
import { platformsText, pluginStatus } from './PluginPage'
import { relativeTime } from '../format'
import { api, errorText } from '../api'
import { useStore } from '../store'
import { CheckForUpdates, lastCheckText } from './UpdatePage'
import { systemLanguage, t } from '../i18n'

export function SettingsPage() {
  const { settings, plugins, updateSettings, setTheme, navigate, toast, update, checkUpdates, checkingUpdates } = useStore()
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
          <select className="native" value={settings.language} onChange={(e) => updateSettings({ language: e.target.value as LanguagePreference })}>
            <option value="system">{t('System language ({name})', { name: LANGUAGE_NAMES[systemLanguage()] })}</option>
            {UI_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_NAMES[l]}
              </option>
            ))}
          </select>
        </Row>
      </Group>

      <Group title={t('Updates')} note={t('New versions come from LaunchPlay releases on GitHub. Nothing is installed until you press Update.')}>
        <Row label={`LaunchPlay ${update?.currentVersion ?? __APP_VERSION__}`} hint={update ? lastCheckText(update) : undefined}>
          {update?.latest && (
            <button className="btn primary sm" onClick={() => navigate({ page: 'update' })}>
              <CircleArrowUp size={14} /> {t('New version {version}', { version: update.latest.version })}
            </button>
          )}
          {update && <CheckForUpdates update={update} />}
        </Row>
        <Row label={t('Check for updates automatically')}>
          <Toggle checked={settings.updates.autoCheck} onChange={(v) => set('updates', { autoCheck: v })} />
        </Row>
        <Row label={t('Offer beta versions')} hint={t('Pre-releases get new features first but may have bugs')}>
          <Toggle
            checked={settings.updates.prerelease}
            onChange={async (v) => {
              await set('updates', { prerelease: v })
              void api.checkForUpdates()
            }}
          />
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

      <Group title={t('Game updates')} note={t('New versions of games come from their catalogs and manifests. A game that has its own update command updates itself; otherwise the new version is downloaded and replaces the old files, keeping saves.')}>
        <Row label={t('Look for new versions of installed games')} hint={t('Catalogs are also checked in the background, every hour by default')}>
          <button className="btn sm" disabled={checkingUpdates} onClick={() => checkUpdates()}>
            <RefreshCw size={14} className={checkingUpdates ? 'spin' : ''} /> {checkingUpdates ? t('Checking…') : t('Check for updates')}
          </button>
        </Row>
        <Row label={t('Install game updates automatically')} hint={t('A game that is running is updated after you close it')}>
          <Toggle checked={settings.gameUpdates.autoInstall} onChange={(v) => set('gameUpdates', { autoInstall: v })} />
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

      <Group
        title={t('Plugins')}
        note={t('Plugins install and run games made for other systems (Windows games through Wine, console games through emulators) and find details of games.')}
      >
        {plugins.map((p) => {
          const status = pluginStatus(p)
          return (
            <Row
              key={p.id}
              label={
                <span className="plugin-row-name">
                  <Puzzle size={16} /> {t(p.name)}
                </span>
              }
              hint={platformsText(p)}
              onClick={() => navigate({ page: 'plugin', id: p.id })}
            >
              <span className={`status-pill ${status.tone}`}>{status.text}</span>
              <ChevronRight size={18} className="chevron" />
            </Row>
          )
        })}
        <Row label="">
          <button className="btn sm" onClick={() => api.refreshPlugins()}>
            <RefreshCw size={14} /> {t('Check again')}
          </button>
          <button
            className="btn sm"
            onClick={async () => {
              const dir = await api.pickFolder(t('Choose a plugin folder'))
              if (!dir) return
              try {
                const p = await api.installPlugin(dir)
                toast(t('Plugin «{name}» installed', { name: p.name }))
                navigate({ page: 'plugin', id: p.id })
              } catch (e) {
                toast(t('Could not install the plugin: {error}', { error: errorText(e) }))
              }
            }}
          >
            <Plus size={14} /> {t('Install plugin…')}
          </button>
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

      <Group title={t('Friends')} note={t('Only links to catalogs and games are shared with friends, never game files or saves.')}>
        <Row label={t('Name shown to friends')} hint={t('Your user name on this computer when empty')}>
          <input className="native" value={settings.social.displayName} maxLength={64} onChange={(e) => set('social', { displayName: e.target.value })} />
        </Row>
        <Row label={t('Connect to friends directly')} hint={t('Over the internet through HyperDHT, without servers of ours. Friends you connect to see your IP address.')}>
          <Toggle checked={settings.social.directConnections} onChange={(v) => set('social', { directConnections: v })} />
        </Row>
        <Row label={t('Find friends on the local network')} hint={t('Announces your id on this network (mDNS), so friends nearby connect without the internet')}>
          <Toggle checked={settings.social.localNetwork} disabled={!settings.social.directConnections} onChange={(v) => set('social', { localNetwork: v })} />
        </Row>
        <Row label={t('Show my library to friends')} hint={t('Connected friends get links to your catalogs and games, and their updates')}>
          <Toggle checked={settings.social.showLibrary} onChange={(v) => set('social', { showLibrary: v })} />
        </Row>
        <Row label={t('Show friends what I am playing')}>
          <Toggle checked={settings.social.showNowPlaying} onChange={(v) => set('social', { showNowPlaying: v })} />
        </Row>
      </Group>

      <p className="about">
        LaunchPlay {__APP_VERSION__}
        <br />
        {t('Made by')}{' '}
        <a href="https://criticmind.ai" target="_blank" rel="noreferrer">
          Criticmind, Inc.
        </a>
        {' · '}
        {t('Free to use, share and modify with credit to the author')}
      </p>
    </div>
  )
}
