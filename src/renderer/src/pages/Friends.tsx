import { Copy, FolderOpen, Link2, Radio, Share2, ShieldCheck, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { shortPeerId } from '../../../shared/share'
import type { PeerIdentity } from '../../../shared/types'
import { api, errorText } from '../api'
import { OpenShareDialog, PeerAvatar, ShareDialog, useCopy } from '../components/SharedLibrary'
import { t } from '../i18n'
import { useStore } from '../store'

/**
 * Friends (docs/friends.md): this launcher's identity, sharing the library as a signed link
 * or file, and opening a friend's. Only links travel, never game files.
 */
export function Friends() {
  const { settings, toast } = useStore()
  const [me, setMe] = useState<PeerIdentity | null>(null)
  const [dialog, setDialog] = useState<'share' | 'open' | null>(null)
  const copy = useCopy()
  const displayName = settings?.social.displayName

  useEffect(() => {
    api.getIdentity().then(setMe, (e) => toast(errorText(e)))
  }, [displayName, toast])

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
          <button className="btn primary" onClick={() => setDialog('share')}>
            <Share2 size={16} /> {t('Share library')}
          </button>
          <button className="btn" onClick={() => setDialog('open')}>
            <FolderOpen size={16} /> {t('Open a friend’s library')}
          </button>
        </div>
      </div>

      <h2 className="section-title">{t('Friends')}</h2>
      <div className="empty friends-empty">
        <Users size={28} />
        <div>{t('No friends yet. Send your library to a friend as a link or a file, or open the one they sent you.')}</div>
      </div>

      {dialog === 'share' && <ShareDialog onClose={() => setDialog(null)} />}
      {dialog === 'open' && <OpenShareDialog onClose={() => setDialog(null)} />}
    </div>
  )
}
