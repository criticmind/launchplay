import { ChevronLeft, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { t } from '../i18n'

/** Window drag area with back button and global search (⌘K / Ctrl+K). */
export function TopBar({ transparent }: { transparent?: boolean }) {
  const { canGoBack, back, navigate, route } = useStore()
  const [q, setQ] = useState(route.page === 'library' ? (route.query ?? '') : '')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'f')) {
        e.preventDefault()
        input.current?.focus()
      }
      if (e.key === 'Escape' && document.activeElement === input.current) input.current?.blur()
      if ((e.metaKey || e.altKey) && e.key === 'ArrowLeft') back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [back])

  useEffect(() => {
    if (route.page !== 'library') setQ('')
  }, [route.page])

  return (
    <header className={`topbar drag-region ${transparent ? 'transparent' : ''}`}>
      <button className="icon-btn ghost no-drag" disabled={!canGoBack} onClick={back} aria-label={t('Back')}>
        <ChevronLeft size={20} />
      </button>
      <div className="search no-drag">
        <Search size={15} />
        <input
          ref={input}
          value={q}
          placeholder={t('Search games')}
          onChange={(e) => {
            setQ(e.target.value)
            navigate({ page: 'library', query: e.target.value })
          }}
        />
        <kbd>⌘K</kbd>
      </div>
      <div className="topbar-spacer" />
    </header>
  )
}
