import { ChevronLeft, ChevronRight, Puzzle, RefreshCw, Trash2 } from 'lucide-react'
import { platformName, provides, type PluginInfo } from '../../../shared/plugins'
import { findPage, type SettingsValue } from '../../../shared/settings-schema'
import { api, errorText } from '../api'
import { Group, Row, SchemaForm } from '../components/SettingsForm'
import { Toggle } from '../components/ui'
import { t } from '../i18n'
import { useStore } from '../store'

/** Short status text and its tone, for lists and the plugin page. */
export function pluginStatus(p: PluginInfo): { text: string; tone: 'ok' | 'warn' | 'off' | 'error' } {
  if (p.status.state === 'error') return { text: t('Broken'), tone: 'error' }
  if (p.status.state === 'unsupported-host') return { text: t('Not for this system'), tone: 'off' }
  if (!p.enabled) return { text: t('Disabled'), tone: 'off' }
  if (p.status.state === 'unavailable') return { text: t('Needs setup'), tone: 'warn' }
  return { text: t('Ready'), tone: 'ok' }
}

export function platformsText(p: Pick<PluginInfo, 'platforms' | 'provides'>): string {
  if (!p.platforms.length && provides(p, 'metadata')) return t('Game details: descriptions, art, genres')
  return p.platforms.map((x) => (x === 'host' ? t('This computer') : platformName(x))).join(', ')
}

/**
 * A plugin's page: what it runs, whether it works here, and its options rendered from its
 * settings schema. Nested schema pages open as sub-pages (route.sub) with breadcrumbs.
 */
export function PluginPage({ id, sub }: { id: string; sub?: string }) {
  const { plugins, settings, navigate, back, toast } = useStore()
  const p = plugins.find((x) => x.id === id)
  if (!p || !settings) return <div className="page-pad">{t('Plugin not found')}</div>

  const values = settings.plugins[id]?.config ?? {}
  const trail = sub && p.settings ? (findPage(p.settings, sub) ?? []) : []
  const page = trail[trail.length - 1]
  const nodes = page ? page.children : (p.settings?.children ?? [])
  const status = pluginStatus(p)

  const change = async (key: string, value: SettingsValue | null) => {
    try {
      await api.updatePluginConfig(id, { [key]: value })
    } catch (e) {
      toast(t('Could not save: {error}', { error: errorText(e) }))
    }
  }

  const setEnabled = async (enabled: boolean) => {
    try {
      await api.setPluginEnabled(id, enabled)
    } catch (e) {
      toast(errorText(e))
    }
  }

  const remove = async () => {
    try {
      await api.removePlugin(id)
      toast(t('Plugin «{name}» removed', { name: p.name }))
      navigate({ page: 'settings' })
    } catch (e) {
      toast(errorText(e))
    }
  }

  return (
    <div className="page-pad settings plugin-page">
      <nav className="crumbs">
        <button className="icon-btn ghost sm" onClick={back} aria-label={t('Back')}>
          <ChevronLeft size={18} />
        </button>
        <button onClick={() => navigate({ page: 'settings' })}>{t('Settings')}</button>
        <ChevronRight size={14} />
        {trail.length ? <button onClick={() => navigate({ page: 'plugin', id })}>{t(p.name)}</button> : <span>{t(p.name)}</span>}
        {trail.map((pg, i) => (
          <span key={pg.id} className="crumb">
            <ChevronRight size={14} />
            {i < trail.length - 1 ? <button onClick={() => navigate({ page: 'plugin', id, sub: pg.id })}>{t(pg.title)}</button> : <span>{t(pg.title)}</span>}
          </span>
        ))}
      </nav>

      {page ? (
        <div className="page-head">
          <h1>{t(page.title)}</h1>
          {page.description && <p className="page-sub">{t(page.description)}</p>}
        </div>
      ) : (
        <>
          <div className="plugin-head">
            <div className="plugin-icon">
              <Puzzle size={26} />
            </div>
            <div className="plugin-title">
              <h1>{t(p.name)}</h1>
              <div className="plugin-meta">
                {[p.version && `v${p.version}`, p.author, p.kind === 'builtin' ? t('Built in') : t('Installed plugin')].filter(Boolean).join(' · ')}
              </div>
            </div>
            <span className={`status-pill ${status.tone}`}>{status.text}</span>
          </div>
          {p.description && <p className="plugin-desc">{t(p.description)}</p>}

          <Group
            note={
              p.status.state === 'unavailable' || p.status.state === 'error' ? (
                <span className={`status-note ${p.status.state}`}>{t(p.status.message)}</span>
              ) : undefined
            }
          >
            <Row label={t('Enabled')} hint={p.required ? t('LaunchPlay needs this plugin for games made for this computer') : undefined}>
              <Toggle checked={p.enabled} disabled={p.required || p.status.state === 'error'} onChange={setEnabled} />
            </Row>
            {provides(p, 'metadata') && <Row label={t('Finds')}>{t('Game details: descriptions, art, genres')}</Row>}
            {p.platforms.length > 0 && <Row label={t('Runs games for')}>{platformsText(p)}</Row>}
            {p.installMethods.length > 0 && <Row label={t('Installs')}>{p.installMethods.map((m) => t(METHOD[m] ?? m)).join(', ')}</Row>}
            {p.path && (
              <Row label={t('Folder')}>
                <code className="ellipsis path-value" title={p.path}>
                  {p.path}
                </code>
              </Row>
            )}
            <Row label="">
              <button className="btn sm" onClick={() => api.refreshPlugins()}>
                <RefreshCw size={14} /> {t('Check again')}
              </button>
              {p.kind === 'external' && (
                <button className="btn sm danger-ghost" onClick={remove}>
                  <Trash2 size={14} /> {t('Remove')}
                </button>
              )}
            </Row>
          </Group>
          {nodes.length > 0 && <h2 className="settings-title">{t('Options')}</h2>}
        </>
      )}

      <SchemaForm nodes={nodes} values={values} onChange={change} onOpenPage={(pg) => navigate({ page: 'plugin', id, sub: pg.id })} />
    </div>
  )
}

const METHOD: Record<string, string> = { archive: 'Archives', file: 'Single files' }
