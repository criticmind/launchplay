import { Link2, Radio, Share2, ShieldCheck, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Friend } from '../../../shared/types'
import { api } from '../api'
import { relativeTime } from '../format'
import { useStore } from '../store'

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
        <h1>Друзья</h1>
        <span className="pill soon">скоро</span>
      </div>

      <div className="feature-banner">
        <div className="feature-text">
          <h2>Делитесь библиотеками напрямую</h2>
          <p className="muted">
            Подключайтесь к друзьям без серверов: обменивайтесь каталогами и ссылками на игры, смотрите, кто во что играет. Передаются только ссылки
            на манифесты, сами игры скачиваются из их источников.
          </p>
          <div className="feature-points">
            <span>
              <Radio size={15} /> Прямое соединение
            </span>
            <span>
              <ShieldCheck size={15} /> Ключи хранятся только у вас
            </span>
            <span>
              <Link2 size={15} /> Обмен ссылками и каталогами
            </span>
          </div>
        </div>
        <div className="feature-actions">
          <button className="btn primary" disabled>
            <UserPlus size={16} /> Добавить друга
          </button>
          <button className="btn" disabled>
            <Share2 size={16} /> Поделиться библиотекой
          </button>
        </div>
      </div>

      <h2 className="section-title">Предпросмотр</h2>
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
                  {playing ? `Играет в ${playing.manifest.title}` : f.online ? 'В сети' : `Был(а) ${relativeTime(f.lastSeenAt)}`}
                </div>
              </div>
              <code className="peer">{f.peerId}</code>
              <button className="btn sm" disabled>
                Библиотека
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
