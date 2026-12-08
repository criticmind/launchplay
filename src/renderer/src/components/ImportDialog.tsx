import { Archive, Check, FileCode2, Folder, ImagePlus, Loader2, Package, Sparkles, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { ImportCandidate, ImportKind } from '../../../shared/types'
import { makeArt, styleForTitle } from '../../../shared/mock/art'
import { api, errorText } from '../api'
import { bytes } from '../format'
import { useStore } from '../store'
import { Segmented, Toggle } from './ui'

const KIND: Record<ImportKind, { label: string; icon: typeof Archive }> = {
  archive: { label: 'Архив', icon: Archive },
  installer: { label: 'Установщик', icon: Package },
  executable: { label: 'Исполняемый файл', icon: FileCode2 },
  'app-bundle': { label: 'Приложение', icon: Package },
  folder: { label: 'Папка с игрой', icon: Folder }
}

const GENRES = ['Экшен', 'Приключения', 'RPG', 'Стратегия', 'Головоломка', 'Гонки', 'Симулятор', 'Платформер', 'Рогалик', 'Хоррор', 'Вечеринка']

export function ImportDialog() {
  const { importState, closeImport } = useStore()
  if (!importState) return null
  return (
    <div className="modal-backdrop" onMouseDown={closeImport}>
      <div className="modal import" role="dialog" aria-label="Добавить игру" onMouseDown={(e) => e.stopPropagation()}>
        {importState.loading ? (
          <div className="import-loading">
            <Loader2 className="spin" size={28} />
            <div>
              Читаем <b>{importState.name}</b>…
            </div>
          </div>
        ) : (
          <ImportForm candidate={importState.candidate} />
        )}
      </div>
    </div>
  )
}

function ImportForm({ candidate: c }: { candidate: ImportCandidate }) {
  const { closeImport, navigate, toast, settings, game } = useStore()
  const [useCatalog, setUseCatalog] = useState(Boolean(c.catalogMatch))
  const [title, setTitle] = useState(c.suggested.title)
  const [developer, setDeveloper] = useState(c.suggested.developer ?? '')
  const [version, setVersion] = useState(c.suggested.version ?? '')
  const [genres, setGenres] = useState<string[]>([])
  const [executable, setExecutable] = useState(c.executables[0] ?? '')
  const [poster, setPoster] = useState<string | undefined>()
  const [mode, setMode] = useState<'copy' | 'in-place'>('copy')
  const [favorite, setFavorite] = useState(false)
  const [restore, setRestore] = useState(c.existingBackups > 0)
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const alreadyInLibrary = useCatalog && c.catalogMatch ? game(c.catalogMatch.entry.id) : undefined
  const canStayInPlace = c.kind === 'folder' || c.kind === 'app-bundle'
  const KindIcon = KIND[c.kind].icon

  // Live preview of the generated poster while the user types the title.
  const generated = useMemo(() => {
    const { style, seed } = styleForTitle(title.trim() || c.suggested.title)
    return makeArt(style, 'poster', seed, title.trim() || c.suggested.title)
  }, [title, c.suggested.title])
  const previewPoster = useCatalog && c.catalogMatch?.entry.poster ? c.catalogMatch.entry.poster : (poster ?? generated)

  const target = mode === 'in-place' && canStayInPlace ? c.path : `${settings?.libraryPath ?? '~/Games/LaunchPlay'}/${useCatalog && c.catalogMatch ? c.catalogMatch.entry.id : c.suggested.id}`

  async function submit() {
    setBusy(true)
    try {
      const g = await api.importGame({
        path: c.path,
        kind: c.kind,
        useCatalog: useCatalog && c.catalogMatch ? { catalogId: c.catalogMatch.catalogId, gameId: c.catalogMatch.entry.id } : undefined,
        title: title.trim() || c.suggested.title,
        developer: developer.trim(),
        genres,
        version: version.trim(),
        executable,
        poster,
        mode: canStayInPlace ? mode : 'copy',
        restoreSaves: restore,
        favorite
      })
      closeImport()
      navigate({ page: 'game', id: g.manifest.id })
      toast(
        g.state.install.kind === 'installed'
          ? `«${g.manifest.title}» добавлена в библиотеку`
          : `Устанавливаем «${g.manifest.title}»${restore ? ', сохранения восстановим после установки' : ''}`
      )
    } catch (e) {
      setBusy(false)
      toast(`Не удалось добавить игру: ${errorText(e)}`)
    }
  }

  return (
    <>
      <div className="modal-head">
        <h3>Добавить игру с диска</h3>
        <button className="icon-btn ghost" onClick={closeImport} aria-label="Закрыть">
          <X size={18} />
        </button>
      </div>

      <div className="import-source">
        <div className="import-source-icon">
          <KindIcon size={20} />
        </div>
        <div className="import-source-main">
          <div className="import-source-name">{c.name}</div>
          <div className="muted small">
            {KIND[c.kind].label} · {bytes(c.sizeBytes)} · <code>{c.path}</code>
          </div>
        </div>
      </div>

      {c.catalogMatch && (
        <label className={`catalog-match ${useCatalog ? 'on' : ''}`}>
          <Sparkles size={18} />
          <div className="catalog-match-text">
            <b>Похоже на «{c.catalogMatch.entry.title}» из каталога</b>
            <div className="muted small">Возьмём описание, постеры и скриншоты из каталога, а файлы игры — с диска.</div>
          </div>
          <Toggle checked={useCatalog} onChange={setUseCatalog} />
        </label>
      )}

      <div className="import-body">
        <div className="import-poster">
          <img src={previewPoster} alt="" />
          {!(useCatalog && c.catalogMatch) && (
            <>
              <button className="btn sm" onClick={() => fileInput.current?.click()}>
                <ImagePlus size={14} /> {poster ? 'Заменить' : 'Свой постер'}
              </button>
              {poster && (
                <button className="link small" onClick={() => setPoster(undefined)}>
                  Сгенерировать
                </button>
              )}
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  const r = new FileReader()
                  r.onload = () => setPoster(String(r.result))
                  r.readAsDataURL(f)
                }}
              />
            </>
          )}
        </div>

        <div className="import-fields">
          {!(useCatalog && c.catalogMatch) && (
            <>
              <Field label="Название">
                <input className="native wide" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
              </Field>
              <div className="field-row">
                <Field label="Разработчик">
                  <input className="native wide" value={developer} placeholder="Необязательно" onChange={(e) => setDeveloper(e.target.value)} />
                </Field>
                <Field label="Версия">
                  <input className="native wide" value={version} placeholder="1.0" onChange={(e) => setVersion(e.target.value)} />
                </Field>
              </div>
              <Field label="Жанры">
                <div className="chips tight">
                  {GENRES.map((g) => (
                    <button
                      key={g}
                      className={`chip sm ${genres.includes(g) ? 'active' : ''}`}
                      onClick={() => setGenres((gs) => (gs.includes(g) ? gs.filter((x) => x !== g) : [...gs, g]))}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </Field>
            </>
          )}

          {c.kind !== 'installer' && (
            <Field label="Что запускать">
              <select className="native wide" value={executable} onChange={(e) => setExecutable(e.target.value)}>
                {c.executables.length === 0 && <option value="">Определим после распаковки</option>}
                {c.executables.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
          )}

          {canStayInPlace && (
            <Field label="Файлы игры">
              <Segmented
                size="sm"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'copy', label: 'Скопировать в библиотеку' },
                  { value: 'in-place', label: 'Оставить на месте' }
                ]}
              />
            </Field>
          )}

          <div className="import-target muted small">
            {c.kind === 'archive' ? 'Распакуем в ' : c.kind === 'installer' ? 'Установщик поставит игру в ' : mode === 'in-place' && canStayInPlace ? 'Запуск из ' : 'Скопируем в '}
            <code>{target}</code>
          </div>

          <div className="import-toggles">
            <label className="toggle-row">
              <Toggle checked={favorite} onChange={setFavorite} /> В избранное
            </label>
            {c.existingBackups > 0 && (
              <label className="toggle-row">
                <Toggle checked={restore} onChange={setRestore} /> Восстановить сохранения ({c.existingBackups})
              </label>
            )}
          </div>
        </div>
      </div>

      <div className="modal-actions">
        {alreadyInLibrary && (
          <span className="muted small grow">
            <Check size={13} />
            {alreadyInLibrary.state.install.kind === 'not-installed' ? 'Уже в библиотеке, файлы будут установлены для неё' : 'Уже установлена, файлы будут заменены'}
          </span>
        )}
        <button className="btn" onClick={closeImport}>
          Отмена
        </button>
        <button className="btn primary" disabled={busy || (!title.trim() && !useCatalog)} onClick={submit}>
          {busy ? <Loader2 className="spin" size={16} /> : null}
          {mode === 'in-place' && canStayInPlace ? 'Добавить' : 'Установить'}
        </button>
      </div>
    </>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <div className="field-label">{label}</div>
      {children}
    </div>
  )
}
