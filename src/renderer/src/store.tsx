import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { localizeManifest } from '../../shared/locales'
import type { PluginInfo } from '../../shared/plugins'
import type { AppSettings, ImportCandidate, LibraryGame, ThemePreference } from '../../shared/types'
import type { UpdateStatus } from '../../shared/updates'
import { api, errorText } from './api'
import { systemLanguage, t } from './i18n'

/* ───────────── Navigation ───────────── */

export type Route =
  | { page: 'home' }
  | { page: 'library'; filter?: LibraryFilter; query?: string }
  | { page: 'game'; id: string; tab?: GameTab }
  | { page: 'catalogs'; id?: string }
  | { page: 'friends' }
  | { page: 'settings' }
  /** A plugin's settings; `sub` is the id of a nested settings page of its schema. */
  | { page: 'plugin'; id: string; sub?: string }
  /** A new version of LaunchPlay: release notes and the update button. */
  | { page: 'update' }

export type LibraryFilter = 'all' | 'installed' | 'updates' | 'favorites' | 'not-installed' | 'hidden'
export type GameTab = 'overview' | 'media' | 'saves' | 'files'

/* ───────────── Toasts ───────────── */

export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

interface Store {
  route: Route
  canGoBack: boolean
  navigate(r: Route): void
  back(): void

  games: LibraryGame[]
  loading: boolean
  refresh(): Promise<void>
  game(id: string): LibraryGame | undefined
  toggleFavorite(id: string): Promise<void>
  play(id: string): Promise<void>
  install(id: string): Promise<void>
  /** Updates an installed game to the manifest's version. */
  updateGame(id: string): Promise<void>
  /** Looks for new versions of one game or of all installed games; true while it runs. */
  checkUpdates(id?: string): Promise<void>
  checkingUpdates: boolean

  settings: AppSettings | null
  /** Installed plugins (drivers for other platforms). */
  plugins: PluginInfo[]
  updateSettings(patch: Partial<AppSettings>): Promise<void>
  setTheme(t: ThemePreference): Promise<void>

  /** Import flow: a dropped/picked path being inspected or awaiting confirmation. */
  importState: { loading: true; name: string } | { loading: false; candidate: ImportCandidate } | null
  startImport(path: string, hint?: { name: string; sizeBytes?: number; isDirectory?: boolean }): Promise<void>
  pickAndImport(kind: 'file' | 'folder'): Promise<void>
  closeImport(): void

  /** Add-by-link dialog: open with the link it starts with (empty, pasted or dropped). */
  /** `opened` tells a link opened from outside (launchplay://) apart, so the dialog starts over for each one. */
  linkState: { url: string; opened?: number } | null
  openLink(url?: string): void
  closeLink(): void

  toasts: Toast[]
  toast(text: string, action?: Toast['action']): void
  /** Game being started right now (button shows a spinner). */
  running: string | null
  /** Games whose process is running. */
  playing: string[]
  /** Updates of LaunchPlay itself. */
  update: UpdateStatus | null
}

const Ctx = createContext<Store | null>(null)

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('StoreProvider missing')
  return s
}

let toastId = 0

export function StoreProvider({ children }: { children: ReactNode }) {
  const [history, setHistory] = useState<Route[]>([{ page: 'home' }])
  const [rawGames, setGames] = useState<LibraryGame[]>([])
  const [loading, setLoading] = useState(true)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [plugins, setPlugins] = useState<PluginInfo[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const [running, setRunning] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string[]>([])
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const [importState, setImportState] = useState<Store['importState']>(null)
  const [linkState, setLinkState] = useState<Store['linkState']>(null)
  const [update, setUpdate] = useState<UpdateStatus | null>(null)

  // Titles and descriptions in the UI language, where the game has them (docs/game-metadata.md).
  const lang = settings && settings.language !== 'system' ? settings.language : systemLanguage()
  const games = useMemo(() => rawGames.map((g) => (g.manifest.locales ? { ...g, manifest: localizeManifest(g.manifest, lang) } : g)), [rawGames, lang])

  const refresh = useCallback(async () => {
    setGames(await api.listGames())
    setLoading(false)
  }, [])

  useEffect(() => {
    refresh()
    api.getSettings().then(setSettings)
    api.listPlugins().then(setPlugins)
    api.getUpdateStatus().then(setUpdate)
    // A game or catalog link from a web page or badge (docs/badges.md): the app was started by
    // it, or it arrives while the app runs. It only opens the preview; adding is up to the user.
    const openExternal = (url: string | null) => url && setLinkState({ url, opened: Date.now() })
    api.takeOpenLink().then(openExternal)
    return api.onEvent((e) => {
      if (e.type === 'open-link') openExternal(e.url)
      if (e.type === 'update-changed') setUpdate(e.update)
      if (e.type === 'plugins-changed') setPlugins(e.plugins)
      if (e.type === 'game-updated') setGames((gs) => gs.map((g) => (g.manifest.id === e.game.manifest.id ? e.game : g)))
      else if (e.type === 'library-changed') refresh()
      else if (e.type === 'settings-changed') setSettings(e.settings)
      else if (e.type === 'running-changed') setPlaying(e.running)
    })
  }, [refresh])

  const toast = useCallback((text: string, action?: Toast['action']) => {
    const id = ++toastId
    setToasts((t) => [...t, { id, text, action }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  // Background install results. Titles are looked up when the event arrives.
  const gamesRef = useRef(games)
  gamesRef.current = games
  useEffect(
    () =>
      api.onEvent((e) => {
        if (e.type !== 'install-finished') return
        const title = gamesRef.current.find((g) => g.manifest.id === e.id)?.manifest.title ?? e.id
        if (e.update)
          toast(
            e.error
              ? t('Could not update «{title}»: {error}', { title, error: e.error })
              : t('«{title}» updated to {version}', { title, version: e.update.to })
          )
        else toast(e.error ? t('Could not install «{title}»: {error}', { title, error: e.error }) : t('«{title}» installed', { title }))
      }),
    [toast]
  )

  const startImport = useCallback(
    async (path: string, hint?: { name: string; sizeBytes?: number; isDirectory?: boolean }) => {
      setImportState({ loading: true, name: hint?.name ?? path })
      try {
        setImportState({ loading: false, candidate: await api.inspectImport(path, hint) })
      } catch {
        setImportState(null)
        toast(t('Could not read «{name}»', { name: hint?.name ?? path }))
      }
    },
    [toast]
  )

  const store = useMemo<Store>(() => {
    const game = (id: string) => games.find((g) => g.manifest.id === id)
    return {
      route: history[history.length - 1],
      canGoBack: history.length > 1,
      navigate: (r) => {
        setHistory((h) => [...h.slice(-30), r])
        document.querySelector('.content')?.scrollTo({ top: 0 })
      },
      back: () => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h)),

      games,
      loading,
      refresh,
      game,
      async toggleFavorite(id) {
        const g = game(id)
        if (!g) return
        await api.setFavorite(id, !g.state.favorite)
        toast(t(g.state.favorite ? '«{title}» removed from favorites' : '«{title}» added to favorites', { title: g.manifest.title }))
      },
      async play(id) {
        const g = game(id)
        if (!g) return
        setRunning(id)
        toast(t('Starting «{title}»…', { title: g.manifest.title }))
        try {
          await api.launch(id)
          setTimeout(() => setRunning((r) => (r === id ? null : r)), 2500)
        } catch (e) {
          setRunning((r) => (r === id ? null : r))
          toast(t('Could not start «{title}»: {error}', { title: g.manifest.title, error: errorText(e) }))
        }
      },
      async install(id) {
        const g = game(id)
        try {
          await api.install(id, { restoreSaves: settings?.saves.restoreOnInstall === 'always' })
          if (g) toast(t('Installing «{title}»', { title: g.manifest.title }))
        } catch (e) {
          toast(t('Could not install «{title}»: {error}', { title: g?.manifest.title ?? id, error: errorText(e) }))
        }
      },

      async updateGame(id) {
        const g = game(id)
        const title = g?.manifest.title ?? id
        try {
          await api.updateGame(id)
          toast(t('Updating «{title}»', { title }))
        } catch (e) {
          toast(t('Could not update «{title}»: {error}', { title, error: errorText(e) }))
        }
      },
      checkingUpdates,
      async checkUpdates(id) {
        setCheckingUpdates(true)
        try {
          const r = await api.checkGameUpdates(id)
          const title = id ? (game(id)?.manifest.title ?? id) : ''
          if (r.updates.length) {
            const latest = id ? gamesRef.current.find((x) => x.manifest.id === id)?.state.install : undefined
            toast(
              id && latest?.kind === 'update-available'
                ? t('«{title}»: version {version} is available', { title, version: latest.latest })
                : t('Updates found: {count}', { count: r.updates.length })
            )
          } else if (r.failed.length) toast(t('Could not check for updates: {error}', { error: r.failed[0].error }))
          else toast(id ? t('«{title}» is up to date', { title }) : t('All games are up to date'))
        } catch (e) {
          toast(t('Could not check for updates: {error}', { error: errorText(e) }))
        } finally {
          setCheckingUpdates(false)
        }
      },

      settings,
      plugins,
      async updateSettings(patch) {
        setSettings(await api.updateSettings(patch))
      },
      async setTheme(theme) {
        await api.setTheme(theme)
        setSettings((s) => (s ? { ...s, theme } : s))
      },

      importState,
      startImport,
      async pickAndImport(kind) {
        const path = await api.pickImportPath(kind)
        if (path) await startImport(path, { name: path.split(/[\\/]/).pop()!, isDirectory: kind === 'folder' })
      },
      closeImport: () => setImportState(null),

      linkState,
      openLink: (url = '') => setLinkState({ url }),
      closeLink: () => setLinkState(null),

      toasts,
      toast,
      running,
      playing,
      update
    }
  }, [history, games, loading, refresh, settings, plugins, toasts, toast, running, playing, importState, startImport, linkState, update, checkingUpdates])

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

/* ───────────── Selectors ───────────── */

export const isInstalled = (g: LibraryGame) => g.state.install.kind === 'installed' || g.state.install.kind === 'update-available'

export function byLastPlayed(a: LibraryGame, b: LibraryGame) {
  return (b.state.lastPlayedAt ?? '').localeCompare(a.state.lastPlayedAt ?? '')
}

export function visible(games: LibraryGame[]) {
  return games.filter((g) => !g.state.hidden)
}
