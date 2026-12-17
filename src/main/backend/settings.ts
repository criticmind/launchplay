import { join } from 'node:path'
import { isUiLanguage } from '../../shared/languages'
import type { AppSettings } from '../../shared/types'
import type { StoredPluginSettings } from '../plugins/registry'
import type { Storage } from './storage'

/**
 * Persisted part of AppSettings; catalogs are stored per catalog in catalogs/<id>/source.json.
 * Plugins keep only what the user changed; defaults come from their schemas.
 */
export type StoredSettings = Omit<AppSettings, 'catalogs' | 'plugins'> & { plugins: StoredPluginSettings }

export function defaultSettings(storage: Storage, home: string): StoredSettings {
  return {
    theme: 'system',
    language: 'system',
    libraryPath: join(home, 'Games', 'LaunchPlay'),
    dataPath: storage.root,
    saves: { backupBeforeUninstall: true, autoBackupAfterSession: true, restoreOnInstall: 'ask', keepBackups: 10 },
    launch: { minimizeOnLaunch: true, closeToTray: false, startAtLogin: false },
    downloads: { maxConcurrent: 2, limitKbps: null },
    gameUpdates: { autoInstall: false },
    updates: { autoCheck: true, prerelease: false },
    social: { displayName: '', showLibrary: true, showNowPlaying: false, directConnections: true, localNetwork: true },
    plugins: {}
  }
}

/** settings.json merged over the defaults, so new settings get a value after an update. */
export async function loadSettings(storage: Storage, home: string): Promise<StoredSettings> {
  const d = defaultSettings(storage, home)
  const s = (await storage.readJson<Partial<StoredSettings>>(storage.path('settings.json'))) ?? {}
  return {
    ...d,
    ...s,
    // The data folder is where this file was read from, whatever the file says.
    dataPath: storage.root,
    // A language this version does not know (or a broken value) falls back to following the system.
    language: isUiLanguage(s.language) ? s.language : 'system',
    saves: { ...d.saves, ...s.saves },
    launch: { ...d.launch, ...s.launch },
    downloads: { ...d.downloads, ...s.downloads },
    gameUpdates: { ...d.gameUpdates, ...s.gameUpdates },
    updates: { ...d.updates, ...s.updates },
    // shareLibraryWithFriends was a placeholder before friends worked: it is dropped, showLibrary replaces it.
    social: (({ shareLibraryWithFriends: _old, ...rest }) => ({ ...d.social, ...rest }))({ ...s.social } as StoredSettings['social'] & { shareLibraryWithFriends?: boolean }),
    plugins: s.plugins && typeof s.plugins === 'object' ? s.plugins : {}
  }
}

export async function saveSettings(storage: Storage, settings: StoredSettings): Promise<void> {
  await storage.writeJson(storage.path('settings.json'), settings)
}
