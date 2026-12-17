import { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, shell, systemPreferences } from 'electron'
import { join } from 'node:path'
import { API_CHANNEL, API_EVENT_CHANNEL, UPDATER_METHODS, type ApiEvent, type ApiMethod, type BackendApi, type LaunchPlayApi } from '../shared/api'
import { resolveLanguage, type UiLanguage } from '../shared/languages'
import { createMockBackend } from '../shared/mock/backend'
import { createDiskBackend } from './backend/disk'
import { handleMediaScheme, registerMediaScheme } from './backend/protocol'
import { Storage } from './backend/storage'
import { UPDATE_REPO } from '../shared/updates'
import { createUpdater } from './updater'

// LAUNCHPLAY_DATA overrides the data folder (tests, portable setups).
// LAUNCHPLAY_MOCK=1 runs the UI on the in-memory mock backend instead of the disk.
const dataDir = process.env.LAUNCHPLAY_DATA || app.getPath('userData')
const useMock = process.env.LAUNCHPLAY_MOCK === '1'

registerMediaScheme()

/** Native dialogs are shown by main, so their few strings are translated here. */
const DIALOG_TEXT: Record<UiLanguage, { addGame: string; gamesAndArchives: string; allFiles: string }> = {
  en: { addGame: 'Add game', gamesAndArchives: 'Games and archives', allFiles: 'All files' },
  ru: { addGame: 'Добавить игру', gamesAndArchives: 'Игры и архивы', allFiles: 'Все файлы' },
  es: { addGame: 'Añadir juego', gamesAndArchives: 'Juegos y archivos comprimidos', allFiles: 'Todos los archivos' },
  de: { addGame: 'Spiel hinzufügen', gamesAndArchives: 'Spiele und Archive', allFiles: 'Alle Dateien' },
  it: { addGame: 'Aggiungi gioco', gamesAndArchives: 'Giochi e archivi', allFiles: 'Tutti i file' },
  fr: { addGame: 'Ajouter un jeu', gamesAndArchives: 'Jeux et archives', allFiles: 'Tous les fichiers' },
  ja: { addGame: 'ゲームを追加', gamesAndArchives: 'ゲームとアーカイブ', allFiles: 'すべてのファイル' },
  ko: { addGame: '게임 추가', gamesAndArchives: '게임 및 압축 파일', allFiles: '모든 파일' },
  zh: { addGame: '添加游戏', gamesAndArchives: '游戏和压缩包', allFiles: '所有文件' },
  vi: { addGame: 'Thêm trò chơi', gamesAndArchives: 'Trò chơi và tệp nén', allFiles: 'Tất cả tệp' }
}

const backend: BackendApi & Partial<LaunchPlayApi> & { ready?: Promise<void> } = useMock
  ? createMockBackend(process.platform)
  : createDiskBackend({
      dataDir,
      platform: process.platform,
      arch: process.arch,
      dirs: { home: app.getPath('home'), appData: app.getPath('appData'), documents: app.getPath('documents') },
      host: {
        reveal: (path) => shell.showItemInFolder(path),
        async openPath(path) {
          const err = await shell.openPath(path)
          if (err) throw new Error(err)
        },
        onRunningChanged(running, settings) {
          if (!settings.launch.minimizeOnLaunch) return
          for (const w of BrowserWindow.getAllWindows()) {
            if (running.length) w.minimize()
            else if (w.isMinimized()) w.restore()
          }
        },
        applySettings(settings) {
          nativeTheme.themeSource = settings.theme
          // Only a packaged app can register itself; in dev this would register the Electron binary.
          if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.launch.startAtLogin })
        }
      },
      fetch: async (url, init) => {
        // net.fetch uses Chromium's network stack (system proxy, file: URLs); it needs the app to be ready.
        await app.whenReady()
        return net.fetch(url, init)
      }
    })

const broadcast = (event: ApiEvent) => {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(API_EVENT_CHANNEL, event)
}

// Updates of LaunchPlay itself from GitHub Releases (docs/updates.md). The mock backend fakes them.
const updater = createUpdater({
  repo: process.env.LAUNCHPLAY_UPDATE_REPO || UPDATE_REPO,
  token: process.env.LAUNCHPLAY_UPDATE_TOKEN || undefined,
  currentVersion: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  packaged: app.isPackaged,
  exePath: process.execPath,
  env: process.env,
  fetch: async (url, init) => {
    await app.whenReady()
    return net.fetch(url, init)
  },
  settings: async () => (await backend.getSettings()).updates,
  onChange: (update) => broadcast({ type: 'update-changed', update }),
  host: {
    tempDir: app.getPath('temp'),
    quit: () => app.quit(),
    relaunch: (execPath) => app.relaunch({ execPath, args: [] })
  }
})

function createWindow() {
  const isMac = process.platform === 'darwin'
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    show: false,
    title: 'LaunchPlay',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#151517' : '#f5f5f7',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 18, y: 18 },
    // Native window controls on Windows/Linux drawn over our own title area.
    titleBarOverlay: isMac ? undefined : { height: 44, color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#fff' : '#000' },
    vibrancy: isMac ? 'sidebar' : undefined,
    visualEffectState: 'followWindow',
    backgroundMaterial: process.platform === 'win32' ? 'mica' : undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Links come from catalogs and manifests too: open only web and mail links outside.
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

ipcMain.handle(API_CHANNEL, async (e, method: ApiMethod, args: unknown[]) => {
  if (method === 'pickImportPath') {
    const win = BrowserWindow.fromWebContents(e.sender)
    const tr = DIALOG_TEXT[resolveLanguage((await backend.getSettings()).language, app.getPreferredSystemLanguages())]
    const opts: Electron.OpenDialogOptions = {
      title: tr.addGame,
      properties: args[0] === 'folder' ? ['openDirectory'] : ['openFile'],
      filters:
        args[0] === 'folder'
          ? undefined
          : [
              { name: tr.gamesAndArchives, extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'exe', 'msi', 'dmg', 'pkg', 'app', 'AppImage', 'sh', 'x86_64'] },
              { name: tr.allFiles, extensions: ['*'] }
            ]
    }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : r.filePaths[0]
  }
  if (method === 'pickFolder') {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts: Electron.OpenDialogOptions = { title: String(args[0] ?? ''), properties: ['openDirectory', 'createDirectory'] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : r.filePaths[0]
  }
  if (method === 'pickFile') {
    const win = BrowserWindow.fromWebContents(e.sender)
    const exts = Array.isArray(args[1]) ? (args[1] as string[]) : null
    const opts: Electron.OpenDialogOptions = { title: String(args[0] ?? ''), properties: ['openFile'], filters: exts?.length ? [{ name: exts.join(', '), extensions: exts }] : undefined }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : r.filePaths[0]
  }
  if (useMock && method === 'setTheme') nativeTheme.themeSource = args[0] as 'system' | 'light' | 'dark'
  if (!useMock && (UPDATER_METHODS as readonly string[]).includes(method)) {
    const fn = updater[method as (typeof UPDATER_METHODS)[number]] as (...a: unknown[]) => Promise<unknown>
    return fn(...args)
  }
  await backend.ready
  const fn = backend[method] as (...a: unknown[]) => Promise<unknown>
  if (typeof fn !== 'function') throw new Error(`Unknown API method ${String(method)}`)
  return fn(...args)
})

ipcMain.handle('launchplay:accent-color', () => {
  try {
    return process.platform === 'darwin' || process.platform === 'win32' ? `#${systemPreferences.getAccentColor().slice(0, 6)}` : null
  } catch {
    return null
  }
})

backend.onEvent(broadcast)

app.whenReady().then(() => {
  handleMediaScheme(new Storage(dataDir))
  createWindow()
  if (!useMock && process.env.LAUNCHPLAY_UPDATE_CHECK !== '0') updater.start()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
