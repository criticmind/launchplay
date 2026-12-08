import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell, systemPreferences } from 'electron'
import { join } from 'node:path'
import { API_CHANNEL, API_EVENT_CHANNEL, type ApiMethod } from '../shared/api'
import { createMockBackend } from '../shared/mock/backend'

// v1: UI only. The backend is the in-memory mock; a disk-backed one (docs/storage.md)
// will implement the same LaunchPlayApi.
const backend = createMockBackend(process.platform)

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
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

ipcMain.handle(API_CHANNEL, async (e, method: ApiMethod, args: unknown[]) => {
  if (method === 'pickImportPath') {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts: Electron.OpenDialogOptions = {
      title: 'Добавить игру',
      properties: args[0] === 'folder' ? ['openDirectory'] : ['openFile'],
      filters:
        args[0] === 'folder'
          ? undefined
          : [
              { name: 'Игры и архивы', extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'exe', 'msi', 'dmg', 'pkg', 'app', 'AppImage', 'sh', 'x86_64'] },
              { name: 'Все файлы', extensions: ['*'] }
            ]
    }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : r.filePaths[0]
  }
  if (method === 'setTheme') nativeTheme.themeSource = args[0] as 'system' | 'light' | 'dark'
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

backend.onEvent((event) => {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(API_EVENT_CHANNEL, event)
})

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
