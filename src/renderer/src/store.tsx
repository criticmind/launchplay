import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AppSettings, LibraryGame, ThemePreference } from '../../shared/types'
import { api } from './api'

/* ───────────── Navigation ───────────── */

export type Route =
  | { page: 'home' }
  | { page: 'library'; filter?: LibraryFilter; query?: string }
  | { page: 'game'; id: string; tab?: GameTab }
  | { page: 'catalogs'; id?: string }
  | { page: 'friends' }
  | { page: 'settings' }

export type LibraryFilter = 'all' | 'installed' | 'favorites' | 'not-installed'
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

  settings: AppSettings | null
  updateSettings(patch: Partial<AppSettings>): Promise<void>
  setTheme(t: ThemePreference): Promise<void>

  toasts: Toast[]
  toast(text: string, action?: Toast['action']): void
  running: string | null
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
  const [games, setGames] = useState<LibraryGame[]>([])
  const [loading, setLoading] = useState(true)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [running, setRunning] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setGames(await api.listGames())
    setLoading(false)
  }, [])

  useEffect(() => {
    refresh()
    api.getSettings().then(setSettings)
    return api.onEvent((e) => {
      if (e.type === 'game-updated') setGames((gs) => gs.map((g) => (g.manifest.id === e.game.manifest.id ? e.game : g)))
      else if (e.type === 'library-changed') refresh()
      else if (e.type === 'settings-changed') setSettings(e.settings)
    })
  }, [refresh])

  const toast = useCallback((text: string, action?: Toast['action']) => {
    const id = ++toastId
    setToasts((t) => [...t, { id, text, action }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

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
        toast(g.state.favorite ? `«${g.manifest.title}» убрана из избранного` : `«${g.manifest.title}» добавлена в избранное`)
      },
      async play(id) {
        const g = game(id)
        if (!g) return
        setRunning(id)
        toast(`Запускаем «${g.manifest.title}»…`)
        await api.launch(id)
        setTimeout(() => setRunning((r) => (r === id ? null : r)), 2500)
      },
      async install(id) {
        const g = game(id)
        await api.install(id)
        if (g) toast(`Установка «${g.manifest.title}» началась`)
      },

      settings,
      async updateSettings(patch) {
        setSettings(await api.updateSettings(patch))
      },
      async setTheme(theme) {
        await api.setTheme(theme)
        setSettings((s) => (s ? { ...s, theme } : s))
      },

      toasts,
      toast,
      running
    }
  }, [history, games, loading, refresh, settings, toasts, toast, running])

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
