import { FolderOpen, Monitor, Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import type { AppSettings } from '../../../shared/types'
import { Segmented, Toggle } from '../components/ui'
import { relativeTime } from '../format'
import { api } from '../api'
import { useStore } from '../store'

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
        <h1>Настройки</h1>
      </div>

      <Group title="Внешний вид">
        <Row label="Тема" hint="По умолчанию следует теме системы">
          <Segmented
            value={settings.theme}
            onChange={setTheme}
            options={[
              { value: 'system', label: <><Monitor size={14} /> Системная</> },
              { value: 'light', label: <><Sun size={14} /> Светлая</> },
              { value: 'dark', label: <><Moon size={14} /> Тёмная</> }
            ]}
          />
        </Row>
        <Row label="Язык">
          <select className="native" value={settings.language} onChange={(e) => updateSettings({ language: e.target.value as 'ru' | 'en' })}>
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </Row>
      </Group>

      <Group title="Хранилище" note="В папке данных лежат манифесты, постеры, скриншоты и резервные копии сохранений. Игры устанавливаются в папку библиотеки.">
        <Row label="Папка библиотеки" hint="Куда устанавливаются игры">
          <code>{settings.libraryPath}</code>
          <button
            className="btn sm"
            onClick={async () => {
              const dir = await api.pickFolder('Папка библиотеки')
              if (!dir) return
              await updateSettings({ libraryPath: dir })
              toast('Новые игры будут устанавливаться в эту папку')
            }}
          >
            <FolderOpen size={14} /> Изменить
          </button>
        </Row>
        <Row label="Папка данных" hint="Метаданные, медиа и сохранения">
          <code>{settings.dataPath}</code>
          <button className="btn sm" onClick={() => api.revealPath(settings.dataPath)}>
            <FolderOpen size={14} /> Открыть
          </button>
        </Row>
      </Group>

      <Group title="Сохранения игр">
        <Row label="Резервная копия перед удалением игры">
          <Toggle checked={settings.saves.backupBeforeUninstall} onChange={(v) => set('saves', { backupBeforeUninstall: v })} />
        </Row>
        <Row label="Резервная копия после каждой игры">
          <Toggle checked={settings.saves.autoBackupAfterSession} onChange={(v) => set('saves', { autoBackupAfterSession: v })} />
        </Row>
        <Row label="Восстанавливать при установке">
          <Segmented
            size="sm"
            value={settings.saves.restoreOnInstall}
            onChange={(v) => set('saves', { restoreOnInstall: v })}
            options={[
              { value: 'ask', label: 'Спрашивать' },
              { value: 'always', label: 'Всегда' },
              { value: 'never', label: 'Никогда' }
            ]}
          />
        </Row>
        <Row label="Хранить копий на игру">
          <select className="native" value={settings.saves.keepBackups} onChange={(e) => set('saves', { keepBackups: Number(e.target.value) })}>
            {[3, 5, 10, 20, 50].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Row>
      </Group>

      <Group title="Запуск">
        <Row label="Сворачивать LaunchPlay при запуске игры">
          <Toggle checked={settings.launch.minimizeOnLaunch} onChange={(v) => set('launch', { minimizeOnLaunch: v })} />
        </Row>
        <Row label="Сворачивать в трей при закрытии">
          <Toggle checked={settings.launch.closeToTray} onChange={(v) => set('launch', { closeToTray: v })} />
        </Row>
        <Row label="Открывать при входе в систему">
          <Toggle checked={settings.launch.startAtLogin} onChange={(v) => set('launch', { startAtLogin: v })} />
        </Row>
      </Group>

      <Group title="Загрузки">
        <Row label="Одновременных загрузок">
          <select className="native" value={settings.downloads.maxConcurrent} onChange={(e) => set('downloads', { maxConcurrent: Number(e.target.value) })}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Row>
        <Row label="Ограничить скорость">
          <select
            className="native"
            value={settings.downloads.limitKbps ?? 0}
            onChange={(e) => set('downloads', { limitKbps: Number(e.target.value) || null })}
          >
            <option value={0}>Без ограничений</option>
            <option value={1024}>1 МБ/с</option>
            <option value={5120}>5 МБ/с</option>
            <option value={20480}>20 МБ/с</option>
          </select>
        </Row>
      </Group>

      <Group title="Каталоги">
        {settings.catalogs.map((c) => (
          <Row key={c.id} label={c.name} hint={`${c.gameCount} игр · обновлён ${relativeTime(c.lastSyncedAt)}`}>
            <code className="ellipsis">{c.url}</code>
          </Row>
        ))}
        <Row label="">
          <button className="btn sm" onClick={() => navigate({ page: 'catalogs' })}>
            Управлять каталогами
          </button>
        </Row>
      </Group>

      <Group title="Друзья" note="Прямое подключение к друзьям без серверов появится в следующих версиях.">
        <Row label="Имя для друзей">
          <input className="native" value={settings.social.displayName} onChange={(e) => set('social', { displayName: e.target.value })} />
        </Row>
        <Row label="Показывать мою библиотеку друзьям">
          <Toggle checked={settings.social.shareLibraryWithFriends} onChange={() => {}} disabled />
        </Row>
      </Group>

      <p className="about">LaunchPlay 0.1.0 · интерфейс на тестовых данных</p>
    </div>
  )
}
