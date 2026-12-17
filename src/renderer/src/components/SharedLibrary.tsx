import { Check, Compass, Copy, FileDown, FolderOpen, Link2, Loader2, Plus, ShieldAlert, ShieldCheck, User, UserCheck, UserPlus, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { localizedTitle } from '../../../shared/locales'
import { peerColor, shortPeerId, SHARE_FILE_EXT } from '../../../shared/share'
import type { CatalogRef, CatalogSource, PeerIdentity, SharedGame, SharedLibrary, ShareExport } from '../../../shared/types'
import { api, errorText } from '../api'
import { date } from '../format'
import { genreList } from '../genres'
import { language, t } from '../i18n'
import { CatalogPreviewModal } from '../pages/Catalogs'
import { useStore } from '../store'
import { CatalogGameModal } from './CatalogGameModal'
import { Cover } from './Cover'
import { Modal } from './ui'

/** Round avatar with the first letter of the name; the color comes from the peer id. */
export function PeerAvatar({ peer, size = 40, online }: { peer: PeerIdentity; size?: number; online?: boolean }) {
  return (
    <div className="avatar" style={{ background: peer.avatarColor ?? peerColor(peer.peerId), width: size, height: size, fontSize: size * 0.42 }}>
      {(peer.displayName.trim()[0] ?? '?').toUpperCase()}
      {online !== undefined && <span className={`presence ${online ? 'on' : ''}`} />}
    </div>
  )
}

/** Copies text and shows a short confirmation. */
export function useCopy() {
  const { toast } = useStore()
  return useCallback(
    async (text: string, done: string) => {
      try {
        await navigator.clipboard.writeText(text)
        toast(done)
      } catch (e) {
        toast(errorText(e))
      }
    },
    [toast]
  )
}

/** "Share library": the signed link to copy, or a .lpshare file to save. */
export function ShareDialog({ onClose }: { onClose(): void }) {
  const [data, setData] = useState<ShareExport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const copy = useCopy()
  const { toast } = useStore()

  useEffect(() => {
    api.createShare().then(setData, (e) => setError(errorText(e)))
  }, [])

  return (
    <Modal
      title={t('Share library')}
      onClose={onClose}
      actions={
        <>
          <button
            className="btn"
            disabled={!data || saving}
            onClick={async () => {
              setSaving(true)
              try {
                const path = await api.saveShareFile()
                if (path) toast(t('Saved to {path}', { path }))
              } catch (e) {
                toast(errorText(e))
              } finally {
                setSaving(false)
              }
            }}
          >
            <FileDown size={15} /> {t('Save as file')}
          </button>
          <button className="btn primary" disabled={!data} onClick={() => data && copy(data.link, t('Link copied'))}>
            <Copy size={15} /> {t('Copy link')}
          </button>
        </>
      }
    >
      {error ? (
        <div className="form-error">{error}</div>
      ) : !data ? (
        <div className="empty small">
          <Loader2 size={18} className="spin" /> {t('Loading…')}
        </div>
      ) : (
        <div className="share-export">
          <p className="muted">
            {t('Send this link or file to a friend. It lists {games} and {catalogs}: only links, never game files or saves. Your friend opens it in LaunchPlay and adds what they like.', {
              games: t('{count} games', { count: data.share.games.length }),
              catalogs: t('{count} catalogs', { count: data.share.catalogs.length })
            })}
          </p>
          <textarea className="share-link" readOnly value={data.link} onFocus={(e) => e.currentTarget.select()} spellCheck={false} />
          {data.skipped > 0 && <div className="muted small">{t('{count} games added from disk are not in the list: they have no link to share.', { count: data.skipped })}</div>}
          <div className="share-signed">
            <ShieldCheck size={15} /> {t('Signed with your key {id}', { id: shortPeerId(data.share.from.peerId) })}
          </div>
        </div>
      )}
    </Modal>
  )
}

/** Paste a friend's share link or pick their .lpshare file. */
export function OpenShareDialog({ onClose }: { onClose(): void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [opened, setOpened] = useState<SharedLibrary | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => input.current?.focus(), [])

  const open = async (value: string) => {
    if (!value.trim()) return
    setBusy(true)
    setError(null)
    try {
      setOpened(await api.openShare(value))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (opened) return <SharedLibraryModal library={opened} onClose={onClose} />
  return (
    <Modal
      title={t('Open a friend’s library')}
      onClose={onClose}
      actions={
        <>
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              const path = await api.pickFile(t('Open a friend’s library'), [SHARE_FILE_EXT, 'json'])
              if (path) void open(path)
            }}
          >
            <FolderOpen size={15} /> {t('Choose file…')}
          </button>
          <button className="btn primary" disabled={busy || !text.trim()} onClick={() => open(text)}>
            {busy ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />} {t('Open')}
          </button>
        </>
      }
    >
      <div className="link-form">
        <textarea
          ref={input}
          className="share-link"
          value={text}
          placeholder="launchplay://share/…"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
          }}
        />
        {error && <div className="form-error">{error}</div>}
        <div className="muted small">{t('Paste the link your friend sent, or choose their .lpshare file. You can also drop the file onto the window.')}</div>
      </div>
    </Modal>
  )
}

/**
 * A friend's library: their catalogs and games, each opened like a catalog or a game link.
 * Nothing is added until the user picks it.
 */
export function SharedLibraryModal({ library, onClose }: { library: SharedLibrary; onClose(): void }) {
  const { games: mine, navigate, toast } = useStore()
  const [sources, setSources] = useState<CatalogSource[]>([])
  const [catalog, setCatalog] = useState<CatalogRef | null>(null)
  const [game, setGame] = useState<SharedGame | null>(null)
  const { share, verified } = library
  const [friend, setFriend] = useState(library.friend)
  const [adding, setAdding] = useState(false)
  const reloadSources = useCallback(() => {
    api.listCatalogs().then(setSources, () => {})
  }, [])
  useEffect(reloadSources, [reloadSources])
  const closeGame = useCallback(() => setGame(null), [])
  const closeCatalog = useCallback(() => setCatalog(null), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !game && !catalog && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [game, catalog, onClose])

  return (
    <>
      <div className="modal-backdrop" onMouseDown={onClose}>
        <div className="catalog-preview" role="dialog" aria-label={share.from.displayName} onMouseDown={(e) => e.stopPropagation()}>
          <div className="catalog-preview-hero shared-hero" style={{ ['--peer' as string]: peerColor(share.from.peerId) }}>
            <div className="catalog-preview-shade" />
            <button className="icon-btn glass catalog-preview-close" onClick={onClose} aria-label={t('Close')}>
              <X size={18} />
            </button>
            <div className="catalog-preview-head">
              <PeerAvatar peer={share.from} size={88} />
              <div className="catalog-preview-info">
                <div className="eyebrow">{t('Friend’s library')}</div>
                <h2>{share.from.displayName}</h2>
                <div className="row-gap shared-meta">
                  {verified ? (
                    <span className="share-signed" title={share.from.peerId}>
                      <ShieldCheck size={15} /> {t('Signed by {id}', { id: shortPeerId(share.from.peerId) })}
                    </span>
                  ) : (
                    <span className="share-unsigned" title={t('The list may have been changed on the way. Every link is still read and checked like any other catalog or game link.')}>
                      <ShieldAlert size={15} /> {t('Signature does not match')}
                    </span>
                  )}
                  {share.createdAt && <span>{date(share.createdAt)}</span>}
                  <span>{t('{count} games', { count: share.games.length })}</span>
                </div>
                <div className="row-gap shared-actions">
                  {friend ? (
                    <span className="pill">
                      <UserCheck size={13} /> {t('In your friends')}
                    </span>
                  ) : (
                    verified && (
                      <button
                        className="btn primary sm"
                        disabled={adding}
                        title={t('Their library is kept on the Friends page, and you can connect directly once they add you too.')}
                        onClick={async () => {
                          setAdding(true)
                          try {
                            await api.addFriend(share.from.peerId, share.from.displayName)
                            setFriend(true)
                            toast(t('{name} is now in your friends', { name: share.from.displayName }))
                          } catch (e) {
                            toast(errorText(e))
                          } finally {
                            setAdding(false)
                          }
                        }}
                      >
                        {adding ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />} {t('Add to friends')}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="catalog-preview-body">
            {share.catalogs.length > 0 && (
              <>
                <h3 className="shared-section">{t('Catalogs')}</h3>
                <div className="shared-catalogs">
                  {share.catalogs.map((c) => {
                    const connected = sources.find((s) => s.url === c.url)
                    return (
                      <button key={c.url} className="shared-catalog" onClick={() => setCatalog(c)}>
                        <Compass size={18} />
                        <span className="shared-catalog-text">
                          <b>{c.name}</b>
                          <span className="muted small ellipsis">{c.url}</span>
                        </span>
                        {connected ? (
                          <span className="pill">
                            <Check size={12} /> {t('Connected')}
                          </span>
                        ) : (
                          <Plus size={16} />
                        )}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
            <h3 className="shared-section">{t('Games')}</h3>
            {share.games.length === 0 ? (
              <div className="empty small">{t('No games to share in this library.')}</div>
            ) : (
              <div className="catalog-preview-games">
                {share.games.map((g) => {
                  const id = g.link.gameId
                  const have = id ? mine.some((x) => x.manifest.id === id) : mine.some((x) => x.state.link?.url === g.link.url)
                  return (
                    <button key={`${g.link.url}#${id ?? ''}`} className="mini-game clickable" onClick={() => setGame(g)}>
                      <div className="mini-poster">
                        <Cover src={g.poster} title={g.title} />
                        {have && (
                          <span className="mini-badge">
                            <Check size={12} /> {t('In library')}
                          </span>
                        )}
                      </div>
                      <div className="mini-title">{localizedTitle({ id: id ?? g.title, ...g }, language())}</div>
                      <div className="card-sub">{genreList(g.genres)}</div>
                    </button>
                  )
                })}
              </div>
            )}
            <div className="muted small">{t('Only links are shared. Games download from their own sources, the same as from a catalog.')}</div>
          </div>
        </div>
      </div>
      {catalog && (
        <CatalogPreviewModal
          catalogRef={catalog}
          sources={sources}
          onClose={closeCatalog}
          onConnect={async (url) => {
            try {
              const src = await api.addCatalog(url)
              toast(t('Catalog «{name}» connected', { name: src.name }))
              reloadSources()
              setCatalog(null)
            } catch (e) {
              toast(errorText(e))
            }
          }}
          onOpenConnected={(id) => {
            onClose()
            navigate({ page: 'catalogs', id })
          }}
        />
      )}
      {game && <CatalogGameModal key={`${game.link.url}#${game.link.gameId ?? ''}`} link={game.link} entry={{ id: game.link.gameId ?? game.title, title: game.title, titles: game.titles, poster: game.poster, genres: game.genres }} onClose={closeGame} />}
    </>
  )
}

/** Add a friend by their invite link (launchplay://friend/…) or bare id. */
export function AddFriendDialog({ initial = '', onClose }: { initial?: string; onClose(): void }) {
  const { toast } = useStore()
  const [invite, setInvite] = useState(initial)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const copy = useCopy()
  const hasName = /[?&]name=[^&]/.test(invite)

  const add = async () => {
    if (!invite.trim()) return
    setBusy(true)
    setError(null)
    try {
      const f = await api.addFriend(invite, name.trim() || undefined)
      toast(t('{name} is now in your friends', { name: f.displayName }))
      onClose()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('Add friend')}
      onClose={onClose}
      actions={
        <>
          <button className="btn" onClick={async () => copy(await api.getInvite(), t('Invite link copied: send it to a friend'))}>
            <Copy size={15} /> {t('Copy my invite link')}
          </button>
          <button className="btn primary" disabled={busy || !invite.trim()} onClick={add}>
            {busy ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />} {t('Add')}
          </button>
        </>
      }
    >
      <form
        className="link-form"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <label className="link-input">
          <Link2 size={16} />
          <input
            autoFocus
            value={invite}
            onChange={(e) => {
              setInvite(e.target.value)
              setError(null)
            }}
            placeholder="launchplay://friend/…"
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        {!hasName && (
          <label className="link-input">
            <User size={16} />
            <input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} placeholder={t('Name (optional)')} />
          </label>
        )}
        {error && <div className="form-error">{error}</div>}
        <div className="muted small">{t('Paste the invite link your friend sent, or their id. Send them your invite link too: you connect once you have added each other.')}</div>
      </form>
    </Modal>
  )
}
