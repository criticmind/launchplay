import { Link2, Radio, Share2, ShieldCheck, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Friend } from '../../../shared/types'
import { api } from '../api'
import { relativeTime } from '../format'
import { useStore } from '../store'
import { t } from '../i18n'

/** Preview of the future serverless (P2P) friends feature. Mock data, actions disabled. */
export function Friends() {
  const { game } = useStore()
  const [friends, setFriends] = useState<Friend[]>([])
  useEffect(() => {
    api.listFriends().then(setFriends)
  }, [])

  return (
    <div className="page-pad">
      <div className="page-head">
        <h1>{t('Friends')}</h1>
        <span className="pill soon">{t('soon')}</span>
      </div>

      <div className="feature-banner">
        <div className="feature-text">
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
          <button className="btn primary" disabled>
            <UserPlus size={16} /> {t('Add friend')}
          </button>
          <button className="btn" disabled>
            <Share2 size={16} /> {t('Share library')}
          </button>
        </div>
      </div>

      <h2 className="section-title">{t('Preview')}</h2>
      <div className="friends">
        {friends.map((f) => {
          const playing = f.nowPlaying ? game(f.nowPlaying) : undefined
          return (
            <div key={f.peerId} className="friend">
              <div className="avatar" style={{ background: f.avatarColor }}>
                {f.displayName[0]}
                <span className={`presence ${f.online ? 'on' : ''}`} />
              </div>
              <div className="friend-main">
                <div className="friend-name">{f.displayName}</div>
                <div className="friend-sub">
                  {playing ? t('Playing {title}', { title: playing.manifest.title }) : f.online ? t('Online') : t('Seen {when}', { when: relativeTime(f.lastSeenAt) })}
                </div>
              </div>
              <code className="peer">{f.peerId}</code>
              <button className="btn sm" disabled>
                {t('Library')}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
