import { Archive, Check, FileCode2, Folder, Gamepad2, ImagePlus, Loader2, Package, Puzzle, Sparkles, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { ImportCandidate, ImportKind } from '../../../shared/types'
import { availableFields, type MetadataCandidate } from '../../../shared/metadata'
import { METADATA_PLUGIN_ID } from '../../../shared/builtin-plugins'
import { platformName, resolveRun } from '../../../shared/plugins'
import { ROM_PLATFORMS } from '../../../shared/roms'
import { hostPlatform } from '../platform'
import { MetadataSearch } from './MetadataSearch'
import { makeArt, styleForTitle } from '../../../shared/mock/art'
import { slugify } from '../../../shared/naming'
import { api, errorText } from '../api'
import { bytes } from '../format'
import { useStore } from '../store'
import { Segmented, Toggle } from './ui'
import { t } from '../i18n'
import { genreId, genreIds, genreLabel } from '../genres'

const KIND: Record<ImportKind, { label: string; icon: typeof Archive }> = {
  archive: { label: 'Archive', icon: Archive },
  installer: { label: 'Installer', icon: Package },
  executable: { label: 'Executable', icon: FileCode2 },
  'app-bundle': { label: 'Application', icon: Package },
  folder: { label: 'Game folder', icon: Folder },
  rom: { label: 'ROM', icon: Gamepad2 }
}

// Standard genres offered as chips; any other genre can be typed in. Stored as slugs, shown translated.
const SUGGESTED_GENRES = ['action', 'adventure', 'rpg', 'strategy', 'shooter', 'puzzle', 'racing', 'simulation', 'platformer', 'roguelike', 'horror', 'party']

export function ImportDialog() {
  const { importState, closeImport } = useStore()
  if (!importState) return null
  return (
    <div className="modal-backdrop" onMouseDown={closeImport}>
      <div className="modal import" role="dialog" aria-label={t('Add game')} onMouseDown={(e) => e.stopPropagation()}>
        {importState.loading ? (
          <div className="import-loading">
            <Loader2 className="spin" size={28} />
            <div>
              {t('Reading')} <b>{importState.name}</b>…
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
  const { closeImport, navigate, toast, settings, game, plugins } = useStore()
  const [details, setDetails] = useState<MetadataCandidate | null>(null)
  const [detailsQuery, setDetailsQuery] = useState(c.suggested.title)
  const [useCatalog, setUseCatalog] = useState(Boolean(c.catalogMatch))
  const [title, setTitle] = useState(c.suggested.title)
  const [developer, setDeveloper] = useState(c.suggested.developer ?? '')
  const [version, setVersion] = useState(c.suggested.version ?? '')
  const [genres, setGenres] = useState<string[]>([])
  const [customGenre, setCustomGenre] = useState('')
  const [executable, setExecutable] = useState(c.executables[0] ?? '')
  const [poster, setPoster] = useState<string | undefined>()
  const [mode, setMode] = useState<'copy' | 'in-place'>('copy')
  // A ROM's console: detected, and can be corrected when a .bin was guessed wrong.
  const [system, setSystem] = useState(c.platform)
  const [favorite, setFavorite] = useState(false)
  const [restore, setRestore] = useState(c.existingBackups > 0)
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  // A catalog match, or a game added from disk before and kept in the library without its files.
  const keptLocal = game(`local.${slugify(title)}`)
  const alreadyInLibrary =
    useCatalog && c.catalogMatch
      ? game(c.catalogMatch.entry.id)
      : keptLocal?.state.manifestUrl === 'local:' && keptLocal.state.install.kind === 'not-installed'
        ? keptLocal
        : undefined
  const canStayInPlace = c.kind === 'folder' || c.kind === 'app-bundle' || c.kind === 'rom'
  // Which plugin would run the files, for a game that is not for this computer.
  const plan = useMemo(
    () => (system ? resolveRun({ builds: [{ platform: system, version: '1', url: `file:///${executable || c.name}`, sizeBytes: 0, executable: executable || c.name }] }, plugins, hostPlatform) : null),
    [system, executable, c.name, plugins]
  )
  const KindIcon = KIND[c.kind].icon

  // Live preview of the generated poster while the user types the title.
  const generated = useMemo(() => {
    const { style, seed } = styleForTitle(title.trim() || c.suggested.title)
    return makeArt(style, 'poster', seed, title.trim() || c.suggested.title)
  }, [title, c.suggested.title])
  const previewPoster = useCatalog && c.catalogMatch?.entry.poster ? c.catalogMatch.entry.poster : (poster ?? details?.media?.poster ?? generated)
  const searchOnImport = settings?.plugins[METADATA_PLUGIN_ID]?.config.searchOnImport !== false

  /** Picking a result fills the form; the user can still edit everything. */
  function pickDetails(d: MetadataCandidate | null) {
    setDetails(d)
    if (!d) return
    setTitle(d.title)
    if (d.developer) setDeveloper(d.developer)
    // Standard genres become slugs (shown translated); others are kept as the source wrote them.
    if (d.genres?.length) setGenres(genreIds(d.genres))
  }

  /** A typed genre joins the list; the name of a standard genre, in any UI language, becomes its slug. */
  function addCustomGenre() {
    const id = genreId(customGenre)
    if (id) setGenres((gs) => genreIds([...gs, id]))
    setCustomGenre('')
  }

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
        platform: system,
        poster,
        mode: canStayInPlace ? mode : 'copy',
        restoreSaves: restore,
        favorite,
        metadata: details && !(useCatalog && c.catalogMatch) ? { candidate: details, fields: availableFields(details), query: detailsQuery } : undefined
      })
      closeImport()
      navigate({ page: 'game', id: g.manifest.id })
      toast(
        g.state.install.kind === 'installed'
          ? t('«{title}» added to the library', { title: g.manifest.title })
          : restore
            ? t('Installing «{title}», saves will be restored afterwards', { title: g.manifest.title })
            : t('Installing «{title}»', { title: g.manifest.title })
      )
    } catch (e) {
      setBusy(false)
      toast(t('Could not add the game: {error}', { error: errorText(e) }))
    }
  }

  return (
    <>
      <div className="modal-head">
        <h3>{t('Add a game from disk')}</h3>
        <button className="icon-btn ghost" onClick={closeImport} aria-label={t('Close')}>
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
            {t(KIND[c.kind].label)}
            {system ? ` · ${platformName(system)}` : ''} · {bytes(c.sizeBytes)} · <code>{c.path}</code>
          </div>
        </div>
      </div>

      {c.catalogMatch && (
        <label className={`catalog-match ${useCatalog ? 'on' : ''}`}>
          <Sparkles size={18} />
          <div className="catalog-match-text">
            <b>{t('Looks like «{title}» from a catalog', { title: c.catalogMatch.entry.title ?? '' })}</b>
            <div className="muted small">{t('The description, posters and screenshots come from the catalog, the game files from disk.')}</div>
          </div>
          <Toggle checked={useCatalog} onChange={setUseCatalog} />
        </label>
      )}

      {!(useCatalog && c.catalogMatch) && (
        <div className="import-details">
          <MetadataSearch
            initialQuery={c.suggested.title}
            gameName={title}
            auto={searchOnImport}
            selected={details}
            onSelect={(d, q) => {
              pickDetails(d)
              setDetailsQuery(q)
            }}
            onSetup={(id) => {
              closeImport()
              navigate({ page: 'plugin', id })
            }}
          />
          {details && (
            <div className="meta-note muted">
              <Sparkles size={13} />
              {t('Description, art and videos come from {source}.', { source: details.source.name })}
            </div>
          )}
        </div>
      )}

      <div className="import-body">
        <div className="import-poster">
          <img src={previewPoster} alt="" />
          {!(useCatalog && c.catalogMatch) && (
            <>
              <button className="btn sm" onClick={() => fileInput.current?.click()}>
                <ImagePlus size={14} /> {poster ? t('Replace') : t('Custom poster')}
              </button>
              {poster && (
                <button className="link small" onClick={() => setPoster(undefined)}>
                  {t('Generate')}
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
              <Field label={t('Title')}>
                <input className="native wide" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
              </Field>
              <div className="field-row">
                <Field label={t('Developer')}>
                  <input className="native wide" value={developer} placeholder={t('Optional')} onChange={(e) => setDeveloper(e.target.value)} />
                </Field>
                <Field label={t('Version')}>
                  <input className="native wide" value={version} placeholder="1.0" onChange={(e) => setVersion(e.target.value)} />
                </Field>
              </div>
              <Field label={t('Genres')}>
                <div className="chips tight">
                  {[...new Set([...SUGGESTED_GENRES, ...genres])].map((g) => (
                    <button
                      key={g}
                      className={`chip sm ${genres.includes(g) ? 'active' : ''}`}
                      onClick={() => setGenres((gs) => (gs.includes(g) ? gs.filter((x) => x !== g) : [...gs, g]))}
                    >
                      {genreLabel(g)}
                    </button>
                  ))}
                  <input
                    className="native genre-input"
                    value={customGenre}
                    placeholder={t('Other genre…')}
                    onChange={(e) => setCustomGenre(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ',') return
                      e.preventDefault()
                      addCustomGenre()
                    }}
                    onBlur={addCustomGenre}
                  />
                </div>
              </Field>
            </>
          )}

          {c.kind !== 'installer' && (
            <Field label={t('What to launch')}>
              <select className="native wide" value={executable} onChange={(e) => setExecutable(e.target.value)}>
                {c.executables.length === 0 && <option value="">{t('Detected after unpacking')}</option>}
                {c.executables.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
          )}

          {system && !(useCatalog && c.catalogMatch) && (
            <Field label={t('Console')}>
              <select className="native wide" value={system} onChange={(e) => setSystem(e.target.value)}>
                {[...new Set([...ROM_PLATFORMS, system])].map((p) => (
                  <option key={p} value={p}>
                    {platformName(p)}
                  </option>
                ))}
              </select>
              {plan?.ok ? (
                <div className="muted small import-runner">
                  <Gamepad2 size={13} /> {t('Runs through {plugin}', { plugin: t(plan.pluginName) })}
                </div>
              ) : (
                plan && (
                  <div className="muted small import-runner warn">
                    <Puzzle size={13} />{' '}
                    {plan.blocked[0]
                      ? `${t(plan.blocked[0].pluginName)}: ${plan.blocked[0].message ? t(plan.blocked[0].message) : t('Disabled')}`
                      : t('No plugin runs {platform} games yet', { platform: platformName(system) })}
                    {plan.blocked[0] && (
                      <button
                        className="link small"
                        onClick={() => {
                          closeImport()
                          navigate({ page: 'plugin', id: plan.blocked[0].pluginId })
                        }}
                      >
                        {t('Set up')}
                      </button>
                    )}
                  </div>
                )
              )}
            </Field>
          )}

          {canStayInPlace && (
            <Field label={t('Game files')}>
              <Segmented
                size="sm"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'copy', label: t('Copy into the library') },
                  { value: 'in-place', label: t('Keep where it is') }
                ]}
              />
            </Field>
          )}

          <div className="import-target muted small">
            {c.kind === 'archive' ? t('Unpacks into') : c.kind === 'installer' ? t('The installer puts the game into') : mode === 'in-place' && canStayInPlace ? t('Runs from') : t('Copies into')}{' '}
            <code>{target}</code>
          </div>

          <div className="import-toggles">
            <label className="toggle-row">
              <Toggle checked={favorite} onChange={setFavorite} /> {t('Add to favorites')}
            </label>
            {c.existingBackups > 0 && (
              <label className="toggle-row">
                <Toggle checked={restore} onChange={setRestore} /> {t('Restore saves')} ({c.existingBackups})
              </label>
            )}
          </div>
        </div>
      </div>

      <div className="modal-actions">
        {alreadyInLibrary && (
          <span className="muted small grow">
            <Check size={13} />
            {alreadyInLibrary.state.install.kind === 'not-installed' ? t('Already in the library: these files will be installed for it') : t('Already installed: its files will be replaced')}
          </span>
        )}
        <button className="btn" onClick={closeImport}>
          {t('Cancel')}
        </button>
        <button className="btn primary" disabled={busy || (!title.trim() && !useCatalog)} onClick={submit}>
          {busy ? <Loader2 className="spin" size={16} /> : null}
          {mode === 'in-place' && canStayInPlace ? t('Add') : t('Install')}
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
