import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { API_CHANNEL, API_EVENT_CHANNEL, type ApiEvent, type LaunchPlayApi } from '../shared/api'

const methods = [
  'listGames', 'getGame', 'setFavorite', 'setHidden', 'removeFromLibrary',
  'install', 'uninstall', 'checkGameUpdates', 'updateGame', 'launch', 'revealInFolder',
  'inspectImport', 'importGame', 'pickImportPath', 'pickFolder', 'pickFile', 'revealPath',
  'saveLocations', 'listSaveBackups', 'backupSaves', 'restoreSaves', 'deleteSaveBackup',
  'listCatalogs', 'addCatalog', 'syncCatalog', 'removeCatalog', 'getCatalog', 'previewCatalog', 'previewCatalogGame', 'addFromCatalog',
  'inspectLink', 'previewLinkGame', 'addFromLink',
  'getSettings', 'updateSettings', 'setTheme',
  'listPlugins', 'setPluginEnabled', 'updatePluginConfig', 'installPlugin', 'removePlugin', 'refreshPlugins',
  'searchMetadata', 'applyMetadata', 'refreshMetadata', 'unlinkMetadata',
  'getUpdateStatus', 'checkForUpdates', 'installUpdate',
  'getIdentity', 'createShare', 'saveShareFile', 'openShare', 'listFriends', 'getInvite', 'addFriend', 'renameFriend', 'removeFriend', 'friendLibrary', 'listFriendRequests', 'acceptFriendRequest', 'declineFriendRequest', 'platform', 'takeOpenLink'
] as const satisfies readonly Exclude<keyof LaunchPlayApi, 'onEvent'>[]

// Every API method must be listed above, or the renderer gets "api.x is not a function".
// A method left out fails the type check here: "Property 'x' is missing".
const unlisted: Record<Exclude<Exclude<keyof LaunchPlayApi, 'onEvent'>, (typeof methods)[number]>, never> = {}
void unlisted

const api = Object.fromEntries(
  methods.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(API_CHANNEL, m, args)])
) as unknown as LaunchPlayApi

api.onEvent = (listener) => {
  const handler = (_: unknown, e: ApiEvent) => listener(e)
  ipcRenderer.on(API_EVENT_CHANNEL, handler)
  return () => ipcRenderer.removeListener(API_EVENT_CHANNEL, handler)
}

contextBridge.exposeInMainWorld('launchplay', api)
contextBridge.exposeInMainWorld('launchplayHost', {
  accentColor: () => ipcRenderer.invoke('launchplay:accent-color') as Promise<string | null>,
  /** Absolute path of a dropped File (File.path was removed in Electron 32). */
  pathForFile: (file: File) => webUtils.getPathForFile(file)
})
