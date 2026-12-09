import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { t } from '../i18n'

export function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange(v: boolean): void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={`toggle ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size
}: {
  value: T
  options: readonly { value: NoInfer<T>; label: ReactNode }[]
  onChange(v: NoInfer<T>): void
  size?: 'sm'
}) {
  return (
    <div className={`segmented ${size ?? ''}`} role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Modal({ title, children, onClose, actions }: { title: string; children: ReactNode; onClose(): void; actions: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn ghost" onClick={onClose} aria-label={t('Close')}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-actions">{actions}</div>
      </div>
    </div>
  )
}

export interface MenuItem {
  label: string
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  /** Tooltip, e.g. why the item is disabled. */
  hint?: string
  onSelect(): void
}

const MENU_GAP = 8
const VIEWPORT_MARGIN = 8

/**
 * Dropdown menu. The popup is rendered into document.body with fixed positioning,
 * so it is never clipped by an ancestor with overflow: hidden (e.g. the game hero)
 * or hidden behind a sibling's stacking context. It opens below the trigger and
 * flips above it when there is not enough room (or `up` is set and there is room).
 */
export function Menu({
  trigger,
  items,
  align = 'right',
  up
}: {
  trigger: (open: () => void) => ReactNode
  items: (MenuItem | 'sep')[]
  align?: 'left' | 'right'
  up?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' })
  const [placedUp, setPlacedUp] = useState(!!up)
  const wrapRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) {
      setStyle({ visibility: 'hidden' })
      return
    }
    const place = () => {
      const anchor = wrapRef.current?.getBoundingClientRect()
      const menu = menuRef.current
      if (!anchor || !menu) return
      const vw = window.innerWidth
      const vh = window.innerHeight
      const mw = menu.offsetWidth
      const mh = menu.offsetHeight
      const below = vh - anchor.bottom - MENU_GAP - VIEWPORT_MARGIN
      const above = anchor.top - MENU_GAP - VIEWPORT_MARGIN
      const goUp = up ? above >= mh || above > below : below < mh && above > below
      let left = align === 'left' ? anchor.left : anchor.right - mw
      left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - mw - VIEWPORT_MARGIN))
      const next: CSSProperties = { left, maxHeight: Math.max(goUp ? above : below, 120) }
      if (goUp) next.bottom = vh - anchor.top + MENU_GAP
      else next.top = anchor.bottom + MENU_GAP
      setPlacedUp(goUp)
      setStyle(next)
    }
    place()
    const close = () => setOpen(false)
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!wrapRef.current?.contains(target) && !menuRef.current?.contains(target)) close()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    // Any scroll outside the menu would detach it from its trigger: just close it.
    const onScroll = (e: Event) => !menuRef.current?.contains(e.target as Node) && close()
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, align, up])

  return (
    <div className="menu-wrap" ref={wrapRef}>
      {trigger(() => setOpen((o) => !o))}
      {open &&
        createPortal(
          <div ref={menuRef} className={`menu ${placedUp ? 'up' : ''}`} role="menu" style={style}>
            {items.map((it, i) =>
              it === 'sep' ? (
                <div key={i} className="menu-sep" />
              ) : (
                <button
                  key={i}
                  role="menuitem"
                  disabled={it.disabled}
                  title={it.hint}
                  className={it.danger ? 'danger' : ''}
                  onClick={() => {
                    setOpen(false)
                    it.onSelect()
                  }}
                >
                  {it.icon}
                  {it.label}
                </button>
              )
            )}
          </div>,
          document.body
        )}
    </div>
  )
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress">
      <div style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  )
}
