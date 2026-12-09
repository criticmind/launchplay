import { ExternalLink, ShieldAlert, ShieldCheck, ShieldQuestion, ShieldX } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { SecuritySummary } from '../../../shared/security'
import { date } from '../format'
import { t } from '../i18n'

const ICONS = { clean: ShieldCheck, warning: ShieldAlert, malicious: ShieldX, unmatched: ShieldQuestion }

/**
 * Shield next to a game that its catalog says was scanned. The popover lists the claims and
 * always says that they are the catalog's statement, not something LaunchPlay checked.
 */
export function SecurityBadge({ summary, size = 'sm', label }: { summary: SecuritySummary | null; size?: 'sm' | 'md'; label?: boolean }) {
  const [open, setOpen] = useState(false)
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' })
  const anchor = useRef<HTMLSpanElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useLayoutEffect(() => {
    if (!open) return setStyle({ visibility: 'hidden' })
    const a = anchor.current?.getBoundingClientRect()
    const p = pop.current
    if (!a || !p) return
    const below = window.innerHeight - a.bottom > p.offsetHeight + 16
    const left = Math.max(8, Math.min(a.left + a.width / 2 - p.offsetWidth / 2, window.innerWidth - p.offsetWidth - 8))
    setStyle(below ? { left, top: a.bottom + 8 } : { left, bottom: window.innerHeight - a.top + 8 })
  }, [open])

  if (!summary) return null
  const Icon = ICONS[summary.level]
  const show = () => {
    clearTimeout(closeTimer.current)
    setOpen(true)
  }
  const hide = () => {
    closeTimer.current = setTimeout(() => setOpen(false), 120)
  }
  const title = {
    clean: t('Checked by the catalog'),
    warning: t('The catalog reports warnings'),
    malicious: t('The catalog reports malware'),
    unmatched: t('Scan does not match the files')
  }[summary.level]

  return (
    <span
      ref={anchor}
      className={`security-badge ${summary.level} ${size}`}
      tabIndex={0}
      aria-label={title}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={(e) => e.stopPropagation()}
    >
      <Icon size={size === 'md' ? 16 : 14} />
      {label && <span>{title}</span>}
      {open &&
        createPortal(
          <div ref={pop} className="security-pop" style={style} role="tooltip" onMouseEnter={show} onMouseLeave={hide}>
            <div className={`security-pop-head ${summary.level}`}>
              <Icon size={16} /> {title}
            </div>
            <ul>
              {summary.claims.map((c, i) => (
                <li key={i} className={c.applies ? '' : 'stale'}>
                  <div>
                    <b>{c.scanner}</b> · {resultText(c.result)}
                    {c.scannedAt && <span className="muted"> · {date(c.scannedAt)}</span>}
                  </div>
                  {c.note && <div className="muted small">{c.note}</div>}
                  {!c.applies && <div className="muted small">{t('The scanned file is not one of this game’s current builds.')}</div>}
                  {c.report && (
                    <a href={c.report} target="_blank" rel="noreferrer" className="small">
                      {t('Scan report')} <ExternalLink size={11} />
                    </a>
                  )}
                </li>
              ))}
            </ul>
            <p className="security-disclaimer">
              {t('This is only a statement by the catalog. LaunchPlay did not check these files, so do not take it as a guarantee.')}
            </p>
          </div>,
          document.body
        )}
    </span>
  )
}

function resultText(r: 'clean' | 'warning' | 'malicious') {
  return r === 'clean' ? t('nothing found') : r === 'warning' ? t('warnings') : t('malware found')
}
