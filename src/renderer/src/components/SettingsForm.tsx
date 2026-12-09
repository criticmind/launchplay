import { ChevronRight, FileSearch, FolderOpen, X } from 'lucide-react'
import { useEffect, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import {
  getPath,
  isField,
  visible,
  type ConfigObject,
  type PageNode,
  type SettingsField,
  type SettingsNode,
  type SettingsValue
} from '../../../shared/settings-schema'
import { api } from '../api'
import { t } from '../i18n'
import { Segmented, Toggle } from './ui'

/* Building blocks shared by the app's settings page and schema-driven plugin settings. */

export function Group({ title, children, note }: { title?: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="settings-section">
      {title && <h2>{title}</h2>}
      <div className="settings-group">{children}</div>
      {note && <p className="settings-note">{note}</p>}
    </section>
  )
}

export function Row({ label, hint, children, onClick }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; onClick?: () => void }) {
  return (
    <div className={`settings-row ${onClick ? 'clickable' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}>
      <div className="settings-label">
        {label}
        {hint && <div className="settings-hint">{hint}</div>}
      </div>
      <div className="settings-value">{children}</div>
    </div>
  )
}

/**
 * Renders a settings schema (src/shared/settings-schema.ts): fields as rows, `group` as a
 * titled section, `tabs` as a segmented control, `page` as a row that opens a nested page.
 * Values are read and written by field key only, whatever the layout.
 */
export function SchemaForm({
  nodes,
  values,
  onChange,
  onOpenPage
}: {
  nodes: SettingsNode[]
  values: ConfigObject
  onChange(key: string, value: SettingsValue | null): void
  onOpenPage(page: PageNode): void
}) {
  return <>{renderNodes(nodes, { values, onChange, onOpenPage }, 0)}</>
}

interface FormCtx {
  values: ConfigObject
  onChange(key: string, value: SettingsValue | null): void
  onOpenPage(page: PageNode): void
}

/** Rows (fields and page links) are collected into cards; groups and tabs break them into sections. */
function renderNodes(nodes: SettingsNode[], ctx: FormCtx, depth: number): ReactNode[] {
  const out: ReactNode[] = []
  let rows: ReactNode[] = []
  const flush = () => {
    if (rows.length) out.push(<Group key={`rows-${out.length}`}>{rows}</Group>)
    rows = []
  }
  nodes.forEach((n, i) => {
    if (n.type !== 'tabs' && !visible(n, ctx.values)) return
    if (isField(n)) rows.push(<FieldRow key={n.key} field={n} ctx={ctx} />)
    else if (n.type === 'page') rows.push(<PageRow key={n.id} page={n} ctx={ctx} />)
    else if (n.type === 'group') {
      flush()
      out.push(
        <section key={`g-${i}`} className={`settings-section ${depth ? 'nested' : ''}`}>
          {n.title && <h2>{t(n.title)}</h2>}
          {renderGroupBody(n.children, ctx, depth + 1)}
          {n.description && <p className="settings-note">{t(n.description)}</p>}
        </section>
      )
    } else {
      flush()
      out.push(<TabsBlock key={`t-${i}`} tabs={n.tabs} ctx={ctx} depth={depth} />)
    }
  })
  flush()
  return out
}

/** A group's own rows go into one card; nested groups and tabs follow as sub-sections. */
function renderGroupBody(nodes: SettingsNode[], ctx: FormCtx, depth: number): ReactNode {
  const flat = nodes.every((n) => isField(n) || n.type === 'page')
  if (!flat) return renderNodes(nodes, ctx, depth)
  return (
    <div className="settings-group">
      {(nodes as (SettingsField | PageNode)[])
        .filter((n) => visible(n, ctx.values))
        .map((n) => (n.type === 'page' ? <PageRow key={n.id} page={n} ctx={ctx} /> : <FieldRow key={n.key} field={n} ctx={ctx} />))}
    </div>
  )
}

function TabsBlock({ tabs, ctx, depth }: { tabs: { id: string; title: string; children: SettingsNode[] }[]; ctx: FormCtx; depth: number }) {
  const [tab, setTab] = useState(tabs[0]?.id ?? '')
  const current = tabs.find((x) => x.id === tab) ?? tabs[0]
  return (
    <div className="settings-tabs">
      <div className="settings-tabbar">
        <Segmented value={current.id} onChange={setTab} options={tabs.map((x) => ({ value: x.id, label: t(x.title) }))} />
      </div>
      {renderNodes(current.children, ctx, depth + 1)}
    </div>
  )
}

function PageRow({ page, ctx }: { page: PageNode; ctx: FormCtx }) {
  const summary = page.summaryKey ? getPath(ctx.values, page.summaryKey) : undefined
  return (
    <Row label={t(page.title)} hint={page.description ? t(page.description) : undefined} onClick={() => ctx.onOpenPage(page)}>
      {summary !== undefined && <span className="settings-summary">{summaryText(summary)}</span>}
      <ChevronRight size={18} className="chevron" />
    </Row>
  )
}

function summaryText(v: unknown): string {
  if (typeof v === 'boolean') return v ? t('On') : t('Off')
  if (Array.isArray(v)) return String(v.length)
  return v === null || v === undefined || typeof v === 'object' ? '' : String(v)
}

function FieldRow({ field: f, ctx }: { field: SettingsField; ctx: FormCtx }) {
  const value = getPath(ctx.values, f.key)
  const set = (v: SettingsValue | null) => ctx.onChange(f.key, v)
  const label = t(f.title)
  const hint = f.description ? t(f.description) : undefined

  switch (f.type) {
    case 'boolean':
      return (
        <Row label={label} hint={hint}>
          <Toggle checked={value === true} onChange={set} />
        </Row>
      )
    case 'select':
      return (
        <Row label={label} hint={hint}>
          {f.display === 'segmented' ? (
            <Segmented size="sm" value={String(value ?? '')} onChange={set} options={f.options.map((o) => ({ value: o.value, label: t(o.label) }))} />
          ) : (
            <select className="native" value={String(value ?? '')} onChange={(e) => set(e.target.value)}>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {t(o.label)}
                </option>
              ))}
            </select>
          )}
        </Row>
      )
    case 'number':
      return (
        <Row label={label} hint={hint}>
          <TextInput
            type="number"
            value={typeof value === 'number' ? String(value) : ''}
            min={f.min}
            max={f.max}
            step={f.step}
            onCommit={(s) => set(s.trim() === '' ? null : Number(s))}
          />
          {f.unit && <span>{t(f.unit)}</span>}
        </Row>
      )
    case 'string':
      return f.multiline ? (
        <div className="settings-row stacked">
          <div className="settings-label">
            {label}
            {hint && <div className="settings-hint">{hint}</div>}
          </div>
          <TextArea value={typeof value === 'string' ? value : ''} placeholder={f.placeholder} onCommit={set} />
        </div>
      ) : (
        <Row label={label} hint={hint}>
          <TextInput type={f.secret ? 'password' : 'text'} value={typeof value === 'string' ? value : ''} placeholder={f.placeholder} onCommit={set} wide />
        </Row>
      )
    case 'list':
      return (
        <div className="settings-row stacked">
          <div className="settings-label">
            {label}
            {hint && <div className="settings-hint">{hint}</div>}
          </div>
          <TextArea
            value={Array.isArray(value) ? value.join('\n') : ''}
            placeholder={f.placeholder}
            onCommit={(s) => set(s.split('\n').map((l) => l.trim()).filter(Boolean))}
          />
        </div>
      )
    case 'path': {
      const path = typeof value === 'string' ? value : ''
      const pick = async () => {
        const p = f.pick === 'folder' ? await api.pickFolder(label) : await api.pickFile(label)
        if (p) set(p)
      }
      return (
        <Row label={label} hint={hint}>
          {path ? <code className="ellipsis path-value" title={path}>{path}</code> : <span className="placeholder">{f.placeholder ?? t('Automatic')}</span>}
          {path && (
            <button className="icon-btn ghost sm" title={t('Reset')} onClick={() => set(null)}>
              <X size={14} />
            </button>
          )}
          <button className="btn sm" onClick={pick}>
            {f.pick === 'folder' ? <FolderOpen size={14} /> : <FileSearch size={14} />} {t('Choose…')}
          </button>
        </Row>
      )
    }
  }
}

/** A text input that saves on Enter or when it loses focus, not on every key. */
function TextInput({
  value,
  onCommit,
  wide,
  ...rest
}: { value: string; onCommit(v: string): void; wide?: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => draft !== value && onCommit(draft)
  return (
    <input
      {...rest}
      className={`native ${wide ? 'wide' : ''}`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
    />
  )
}

function TextArea({ value, onCommit, placeholder }: { value: string; onCommit(v: string): void; placeholder?: string }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <textarea
      className="native"
      rows={3}
      value={draft}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
    />
  )
}
