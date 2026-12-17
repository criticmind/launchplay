import { useEffect, useState } from 'react'
import { api, isElectron } from './api'
import { DropZone } from './components/DropZone'
import { ImportDialog } from './components/ImportDialog'
import { LinkDialog } from './components/LinkDialog'
import { Sidebar } from './components/Sidebar'
import { Toasts } from './components/Toasts'
import { TopBar } from './components/TopBar'
import { Catalogs } from './pages/Catalogs'
import { Friends } from './pages/Friends'
import { GameDetail } from './pages/GameDetail'
import { Home } from './pages/Home'
import { Library } from './pages/Library'
import { PluginPage } from './pages/PluginPage'
import { SettingsPage } from './pages/Settings'
import { UpdatePage } from './pages/UpdatePage'
import { language, setLanguage, systemLanguage } from './i18n'
import { useStore } from './store'

function useTheme() {
  const { settings } = useStore()
  const pref = settings?.theme ?? 'system'
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => setSystemDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const dark = pref === 'system' ? systemDark : pref === 'dark'
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    window.launchplayHost?.accentColor().then((c) => c && document.documentElement.style.setProperty('--accent', c))
  }, [])
}

export function App() {
  const { route, settings } = useStore()
  // Switching language re-mounts the UI below (key={lang}) so every string is re-read.
  const lang = settings && settings.language !== 'system' ? settings.language : systemLanguage()
  if (language() !== lang) setLanguage(lang)
  const [platform, setPlatform] = useState<string>('web')
  useTheme()
  useEffect(() => {
    api.platform().then(setPlatform)
  }, [])

  const heroPage = route.page === 'home' || route.page === 'game'

  return (
    <div key={lang} className={`app platform-${platform} ${isElectron ? 'electron' : 'web'}`}>
      <Sidebar />
      <main className="content">
        <TopBar transparent={heroPage} />
        {route.page === 'home' && <Home />}
        {route.page === 'library' && <Library filter={route.filter} query={route.query} />}
        {route.page === 'game' && <GameDetail key={route.id} id={route.id} tab={route.tab} />}
        {route.page === 'catalogs' && <Catalogs selected={route.id} />}
        {route.page === 'friends' && <Friends />}
        {route.page === 'settings' && <SettingsPage />}
        {route.page === 'update' && <UpdatePage />}
        {route.page === 'plugin' && <PluginPage key={`${route.id}/${route.sub ?? ''}`} id={route.id} sub={route.sub} />}
      </main>
      <DropZone />
      <ImportDialog />
      <LinkDialog />
      <Toasts />
    </div>
  )
}
