import { Compass, Gamepad2, Link2, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isShareFile, isShareText } from '../../../shared/share'
import type { CatalogEntry, CatalogSource, GameLink, LinkTarget, SharedLibrary } from '../../../shared/types'
import { api, errorText } from '../api'
import { t } from '../i18n'
import { CatalogPreviewModal, GitHubMark } from '../pages/Catalogs'
import { useStore } from '../store'
import { CatalogGameModal } from './CatalogGameModal'
import { AddFriendDialog, SharedLibraryModal } from './SharedLibrary'
import { Modal } from './ui'

/** A game of a catalog opened by a link, being looked at before adding it on its own. */
type Picked = { entry: CatalogEntry; link: GameLink }

/**
 * Add by link: a game manifest, a game folder on a file server or GitHub, or a catalog file.
 * The link is read first; a game opens its preview (add / install), a catalog opens the catalog
 * preview, where it can be connected, or single games of it added without connecting it.
 */
export function LinkDialog() {
  const { linkState, closeLink } = useStore()
  if (!linkState) return null
  return <LinkFlow key={linkState.opened ?? 0} initialUrl={linkState.url} onClose={closeLink} />
}

function LinkFlow({ initialUrl, onClose }: { initialUrl: string; onClose(): void }) {
  // A friend's invite (launchplay://friend/…) opens Add friend.
  if (/^launchplay:\/\/friend\//i.test(initialUrl.trim())) return <AddFriendDialog initial={initialUrl.trim()} onClose={onClose} />
  return <LinkFlowInner initialUrl={initialUrl} onClose={onClose} />
}

function LinkFlowInner({ initialUrl, onClose }: { initialUrl: string; onClose(): void }) {
  const { navigate, toast } = useStore()
  const [url, setUrl] = useState(initialUrl)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState<LinkTarget | null>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [sources, setSources] = useState<CatalogSource[]>([])
  const [shared, setShared] = useState<SharedLibrary | null>(null)
  const [invite, setInvite] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const open = useCallback(async (link: string) => {
    if (!link.trim()) return
    setBusy(true)
    setError(null)
    try {
      // A friend's library share (its link or .lpshare file) opens the friend's library.
      if (/^launchplay:\/\/friend\//i.test(link.trim())) {
        setInvite(link.trim())
        return
      }
      if (isShareText(link) || isShareFile(link)) {
        setShared(await api.openShare(link))
        return
      }
      const [found, connected] = await Promise.all([api.inspectLink(link), api.listCatalogs()])
      setSources(connected)
      setTarget(found)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }, [])

  // A dropped or pasted link is read right away.
  useEffect(() => {
    if (initialUrl) void open(initialUrl)
    else input.current?.focus()
  }, [initialUrl, open])

  const back = useCallback(() => setTarget(null), [])
  const closePicked = useCallback(() => setPicked(null), [])

  if (invite) return <AddFriendDialog initial={invite} onClose={onClose} />
  if (shared) return <SharedLibraryModal library={shared} onClose={onClose} />

  if (target?.kind === 'game')
    return (
      <CatalogGameModal
        link={target.link}
        entry={{ id: target.preview.manifest.id, title: target.preview.manifest.title }}
        initial={target.preview}
        onClose={onClose}
      />
    )

  if (target?.kind === 'catalog') {
    const p = target.preview
    return (
      <>
        <CatalogPreviewModal
          catalogRef={{ url: p.url, name: p.catalog.info.name }}
          sources={sources}
          initial={p}
          onClose={picked ? closePicked : back}
          onConnect={async (catalogUrl) => {
            try {
              const src = await api.addCatalog(catalogUrl)
              toast(t('Catalog «{name}» connected', { name: src.name }))
              onClose()
              navigate({ page: 'catalogs', id: src.id })
            } catch (e) {
              toast(errorText(e))
            }
          }}
          onOpenConnected={(id) => {
            onClose()
            navigate({ page: 'catalogs', id })
          }}
          onOpenGame={(entry, catalogUrl) => setPicked({ entry, link: { url: catalogUrl, gameId: entry.id } })}
        />
        {picked && <CatalogGameModal key={picked.entry.id} link={picked.link} entry={picked.entry} onClose={closePicked} />}
      </>
    )
  }

  return (
    <Modal
      title={t('Add by link')}
      onClose={onClose}
      actions={
        <>
          <button className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn primary" disabled={busy || !url.trim()} onClick={() => open(url)}>
            {busy ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />} {t('Open')}
          </button>
        </>
      }
    >
      <form
        className="link-form"
        onSubmit={(e) => {
          e.preventDefault()
          void open(url)
        }}
      >
        <label className="link-input">
          <Link2 size={16} />
          <input
            ref={input}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              setError(null)
            }}
            placeholder={t('https://… or owner/repo')}
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        {error && <div className="form-error">{error}</div>}
        <div className="link-kinds">
          <div>
            <Gamepad2 size={16} />
            <span>
              <b>{t('A game')}</b> {t('— its manifest file, or a folder with meta.json (meta.yaml, meta.toml) next to the game files')}
            </span>
          </div>
          <div>
            <Compass size={16} />
            <span>
              <b>{t('A catalog')}</b> {t('— its file, or a folder with catalog.json. Connect it, or add only the games you want')}
            </span>
          </div>
          <div>
            <GitHubMark size={16} />
            <span>
              <b>GitHub</b> {t('— owner/repo, a folder in it (owner/repo/path@branch) or a link to a file')}
            </span>
          </div>
        </div>
      </form>
    </Modal>
  )
}
