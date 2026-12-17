import { Check, Copy, FolderOpen, Library, Link2, MoreHorizontal, Pencil, Radio, Share2, ShieldCheck, Trash2, UserPlus, Users, WifiOff, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { shortPeerId } from '../../../shared/share'
import type { Friend, FriendRequest, PeerIdentity, SharedLibrary } from '../../../shared/types'
import { api, errorText } from '../api'
import { AddFriendDialog, OpenShareDialog, PeerAvatar, ShareDialog, SharedLibraryModal, useCopy } from '../components/SharedLibrary'
import { Menu, Modal } from '../components/ui'
import { relativeTime } from '../format'
import { t } from '../i18n'
import { useStore } from '../store'

type Dialog = { kind: 'share' } | { kind: 'open' } | { kind: 'add' } | { kind: 'rename'; friend: Friend } | { kind: 'remove'; friend: Friend } | { kind: 'library'; library: SharedLibrary }

/**
 * Friends (docs/friends.md): this launcher's identity and invite, the friend list with the
 * last library each friend shared, sharing the library as a signed link or file, and opening
 * a friend's. Only links travel, never game files.
 */
export function Friends() {
  const { settings, toast, navigate } = useStore()
  const [me, setMe] = useState<PeerIdentity | null>(null)
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [requests, setRequests] = useState<FriendRequest[]>([])
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const copy = useCopy()
  const displayName = settings?.social.displayName
  const close = useCallback(() => setDialog(null), [])

  useEffect(() => {
    api.getIdentity().then(setMe, (e) => toast(errorText(e)))
  }, [displayName, toast])

  useEffect(() => {
    const load = () => {
      api.listFriends().then(setFriends, (e) => toast(errorText(e)))
      api.listFriendRequests().then(setRequests, () => {})
    }
    load()
    return api.onEvent((e) => e.type === 'friends-changed' && load())
  }, [toast])

  const openLibrary = async (f: Friend) => {
    try {
      const library = await api.friendLibrary(f.peerId)
      if (library) setDialog({ kind: 'library', library })
    } catch (e) {
      toast(errorText(e))
    }
  }

  return (
    <div className="page-pad">
      <div className="page-head">
        <h1>{t('Friends')}</h1>
      </div>

      <div className="feature-banner">
        <div className="feature-text">
          {me && (
            <div className="me">
              <PeerAvatar peer={me} size={56} />
              <div>
                <div className="me-name">{me.displayName}</div>
                <button className="me-id" title={me.peerId} onClick={() => copy(me.peerId, t('Your id is copied'))}>
                  {t('Your id')}: <code>{shortPeerId(me.peerId)}</code> <Copy size={12} />
                </button>
              </div>
              <button className="btn sm me-invite" onClick={async () => copy(await api.getInvite(), t('Invite link copied: send it to a friend'))}>
                <Link2 size={14} /> {t('Copy invite link')}
              </button>
            </div>
          )}
          <h2>{t('Share libraries directly')}</h2>
          <p className="muted">
            {t('Connect to friends without servers: exchange catalogs and game links, see who plays what. Only links to manifests are sent; games download from their own sources.')}
          </p>
          <div className="feature-points">
            <span>
              <Radio size={15} /> {t('Direct connection')}
            </span>
            <span>
              <ShieldCheck size={15} /> {t('Keys stay on your device')}
            </span>
            <span>
              <Link2 size={15} /> {t('Share links and catalogs')}
            </span>
          </div>
        </div>
        <div className="feature-actions">
          <button className="btn primary" onClick={() => setDialog({ kind: 'add' })}>
            <UserPlus size={16} /> {t('Add friend')}
          </button>
          <button className="btn" onClick={() => setDialog({ kind: 'share' })}>
            <Share2 size={16} /> {t('Share library')}
          </button>
          <button className="btn" onClick={() => setDialog({ kind: 'open' })}>
            <FolderOpen size={16} /> {t('Open a friend’s library')}
          </button>
        </div>
      </div>

      {settings && !settings.social.directConnections && (
        <div className="notice friends-off">
          <WifiOff size={16} />
          <span>{t('Direct connections are off: friends see you offline, and you share libraries only as links or files.')}</span>
          <button className="btn sm" onClick={() => navigate({ page: 'settings' })}>
            {t('Settings')}
          </button>
        </div>
      )}

      {requests.length > 0 && (
        <>
          <h2 className="section-title">{t('Friend requests')}</h2>
          <div className="friends">
            {requests.map((r) => (
              <div key={r.peerId} className="friend">
                <PeerAvatar peer={r} online />
                <div className="friend-main">
                  <div className="friend-name">{r.displayName}</div>
                  <div className="friend-sub">{t('Added you as a friend {when}', { when: relativeTime(r.at) })}</div>
                </div>
                <code className="peer" title={r.peerId}>
                  {shortPeerId(r.peerId)}
                </code>
                <button
                  className="btn sm primary"
                  onClick={() =>
                    api.acceptFriendRequest(r.peerId).then(
                      (f) => toast(t('{name} is now in your friends', { name: f.displayName })),
                      (e) => toast(errorText(e))
                    )
                  }
                >
                  <Check size={14} /> {t('Accept')}
                </button>
                <button className="btn sm" onClick={() => api.declineFriendRequest(r.peerId)}>
                  <X size={14} /> {t('Decline')}
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      <h2 className="section-title">{t('Friends')}</h2>
      {friends && friends.length === 0 ? (
        <div className="empty friends-empty">
          <Users size={28} />
          <div>{t('No friends yet. Send your invite link to a friend and add theirs. You can also send your library as a link or a file.')}</div>
        </div>
      ) : (
        <div className="friends">
          {(friends ?? []).map((f) => (
            <div key={f.peerId} className="friend">
              <PeerAvatar peer={f} online={f.online} />
              <div className="friend-main">
                <div className="friend-name">
                  {f.displayName}
                  {f.ownName && <span className="muted"> · {f.ownName}</span>}
                </div>
                <div className="friend-sub">
                  <span className={f.online ? 'friend-online' : ''}>
                    {f.online && f.nowPlaying ? t('Playing {title}', { title: f.nowPlaying.title }) : f.online ? t('Online') : f.awaiting ? t('Has not added you yet: send them your invite link') : f.lastSeenAt ? t('Seen {when}', { when: relativeTime(f.lastSeenAt) }) : t('Not connected yet')}
                  </span>
                  {' · '}
                  {f.libraryAt
                    ? t('Shared {games} {when}', { games: t('{count} games', { count: f.libraryGames ?? 0 }), when: relativeTime(f.libraryAt) })
                    : t('No library yet')}
                </div>
              </div>
              <code className="peer" title={f.peerId}>
                {shortPeerId(f.peerId)}
              </code>
              <button className="btn sm" disabled={!f.libraryAt} onClick={() => openLibrary(f)}>
                <Library size={14} /> {t('Library')}
              </button>
              <Menu
                items={[
                  { label: t('Rename…'), icon: <Pencil size={15} />, onSelect: () => setDialog({ kind: 'rename', friend: f }) },
                  { label: t('Copy id'), icon: <Copy size={15} />, onSelect: () => copy(f.peerId, t('Id copied')) },
                  'sep',
                  { label: t('Remove from friends'), icon: <Trash2 size={15} />, danger: true, onSelect: () => setDialog({ kind: 'remove', friend: f }) }
                ]}
                trigger={(open) => (
                  <button className="icon-btn ghost" title={t('More')} onClick={open}>
                    <MoreHorizontal size={18} />
                  </button>
                )}
              />
            </div>
          ))}
        </div>
      )}

      {dialog?.kind === 'share' && <ShareDialog onClose={close} />}
      {dialog?.kind === 'open' && <OpenShareDialog onClose={close} />}
      {dialog?.kind === 'add' && <AddFriendDialog onClose={close} />}
      {dialog?.kind === 'library' && <SharedLibraryModal library={dialog.library} onClose={close} />}
      {dialog?.kind === 'rename' && <RenameDialog friend={dialog.friend} onClose={close} />}
      {dialog?.kind === 'remove' && (
        <Modal
          title={t('Remove {name} from friends?', { name: dialog.friend.displayName })}
          onClose={close}
          actions={
            <>
              <button className="btn" onClick={close}>
                {t('Cancel')}
              </button>
              <button
                className="btn danger"
                onClick={async () => {
                  try {
                    await api.removeFriend(dialog.friend.peerId)
                  } catch (e) {
                    toast(errorText(e))
                  }
                  close()
                }}
              >
                <Trash2 size={15} /> {t('Remove')}
              </button>
            </>
          }
        >
          <p className="muted">{t('The library they shared is removed from this computer too. Games you added from it stay in your library.')}</p>
        </Modal>
      )}
    </div>
  )
}

function RenameDialog({ friend, onClose }: { friend: Friend; onClose(): void }) {
  const { toast } = useStore()
  const [name, setName] = useState(friend.displayName)
  const save = async () => {
    try {
      await api.renameFriend(friend.peerId, name.trim() || null)
      onClose()
    } catch (e) {
      toast(errorText(e))
    }
  }
  return (
    <Modal
      title={t('Rename friend')}
      onClose={onClose}
      actions={
        <>
          <button className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="btn primary" onClick={save}>
            {t('Save')}
          </button>
        </>
      }
    >
      <form
        className="link-form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="link-input">
          <Pencil size={16} />
          <input autoFocus value={name} maxLength={64} onChange={(e) => setName(e.target.value)} placeholder={friend.ownName ?? friend.displayName} />
        </label>
        <div className="muted small">{t('Only you see this name. Leave it empty to use the name they chose.')}</div>
      </form>
    </Modal>
  )
}
