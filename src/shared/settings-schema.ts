/**
 * One format for describing options (of a plugin, and later of any part of the app) and
 * for storing their values.
 *
 * A schema is a tree. Layout nodes only arrange the UI:
 *  - `group`  a titled section of rows on the same page;
 *  - `tabs`   tabs, each holding its own nodes;
 *  - `page`   a row that opens a nested settings page (a sub-window), which can nest again.
 * Field nodes hold values: `boolean`, `string`, `number`, `select`, `path`, `list`.
 *
 * The layout never changes where a value is stored: a field's `key` alone decides it.
 * A dotted key ("graphics.dxvk") is stored nested: `{ graphics: { dxvk: true } }`.
 * Values of all plugins live in the global settings object, `settings.plugins[<id>].config`,
 * so any extension can read any other's configuration (see PluginContext).
 */

export type SettingsValue = string | number | boolean | string[] | null
export type ConfigObject = { [key: string]: SettingsValue | ConfigObject }

interface FieldBase {
  /** Storage key, dotted for nesting. Unique within one schema. */
  key: string
  title: string
  description?: string
  /** Show the field only when another field of the same schema has this value. */
  when?: Condition
  /** The plugin reads it at startup only: the UI hints that a restart may be needed. */
  restart?: boolean
  /**
   * A game manifest's launch scenario may set this option for its game
   * (build.launch.<host>.plugins.<plugin>.config). Off for paths, commands and anything
   * a catalog should not control.
   */
  perGame?: boolean
}

export interface Condition {
  key: string
  /** Equal to this value, or to one of these values. */
  equals: SettingsValue | SettingsValue[]
}

export interface BooleanField extends FieldBase {
  type: 'boolean'
  default?: boolean
}

export interface StringField extends FieldBase {
  type: 'string'
  default?: string
  placeholder?: string
  /** Multi-line text area. */
  multiline?: boolean
  /** Shown as dots (passwords, tokens). Stored as plain text, like the rest of settings.json. */
  secret?: boolean
}

export interface NumberField extends FieldBase {
  type: 'number'
  default?: number
  min?: number
  max?: number
  step?: number
  unit?: string
}

export interface SelectField extends FieldBase {
  type: 'select'
  default?: string
  options: { value: string; label: string }[]
  /** How to draw it: a dropdown (default) or a segmented control for 2–4 short options. */
  display?: 'dropdown' | 'segmented'
}

export interface PathField extends FieldBase {
  type: 'path'
  default?: string
  /** What the picker opens. */
  pick: 'file' | 'folder'
  placeholder?: string
}

/** A list of strings, edited one per line (environment variables, extra arguments). */
export interface ListField extends FieldBase {
  type: 'list'
  default?: string[]
  placeholder?: string
}

export type SettingsField = BooleanField | StringField | NumberField | SelectField | PathField | ListField

export interface GroupNode {
  type: 'group'
  title?: string
  description?: string
  when?: Condition
  children: SettingsNode[]
}

export interface TabsNode {
  type: 'tabs'
  tabs: { id: string; title: string; children: SettingsNode[] }[]
}

export interface PageNode {
  type: 'page'
  /** Unique within the schema; used for navigation (breadcrumbs, back). */
  id: string
  title: string
  description?: string
  when?: Condition
  /** A field whose value is shown on the row that opens the page, e.g. "On" or "1920×1080". */
  summaryKey?: string
  children: SettingsNode[]
}

export type SettingsNode = SettingsField | GroupNode | TabsNode | PageNode

export interface SettingsSchema {
  /** Format version, for future changes. */
  version?: 1
  children: SettingsNode[]
}

const FIELD_TYPES = new Set(['boolean', 'string', 'number', 'select', 'path', 'list'])

export const isField = (n: SettingsNode): n is SettingsField => FIELD_TYPES.has(n.type)

/** Every field of the schema, in order, whatever pages, tabs or groups hold it. */
export function schemaFields(schema: SettingsSchema | undefined): SettingsField[] {
  const out: SettingsField[] = []
  const walk = (nodes: SettingsNode[]) => {
    for (const n of nodes) {
      if (isField(n)) out.push(n)
      else if (n.type === 'tabs') n.tabs.forEach((tab) => walk(tab.children))
      else walk(n.children)
    }
  }
  if (schema) walk(schema.children)
  return out
}

/** Finds a nested page by id, with the trail of pages leading to it (for breadcrumbs). */
export function findPage(schema: SettingsSchema, id: string): PageNode[] | null {
  const walk = (nodes: SettingsNode[], trail: PageNode[]): PageNode[] | null => {
    for (const n of nodes) {
      if (isField(n)) continue
      if (n.type === 'tabs') {
        for (const tab of n.tabs) {
          const r = walk(tab.children, trail)
          if (r) return r
        }
        continue
      }
      const next = n.type === 'page' ? [...trail, n] : trail
      if (n.type === 'page' && n.id === id) return next
      const r = walk(n.children, next)
      if (r) return r
    }
    return null
  }
  return walk(schema.children, [])
}

/* ───────────── Values ───────────── */

export function getPath(obj: ConfigObject | undefined, key: string): SettingsValue | ConfigObject | undefined {
  let cur: unknown = obj
  for (const part of key.split('.')) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return undefined
    cur = (cur as ConfigObject)[part]
  }
  return cur as SettingsValue | ConfigObject | undefined
}

/** Returns a copy of `obj` with `key` set; `undefined` removes the key. */
export function setPath(obj: ConfigObject, key: string, value: SettingsValue | undefined): ConfigObject {
  const parts = key.split('.')
  const root: ConfigObject = structuredClone(obj)
  let cur = root
  for (const part of parts.slice(0, -1)) {
    const next = cur[part]
    if (!next || typeof next !== 'object' || Array.isArray(next)) cur[part] = {}
    cur = cur[part] as ConfigObject
  }
  const last = parts[parts.length - 1]
  if (value === undefined) delete cur[last]
  else cur[last] = value
  return root
}

function defaultOf(f: SettingsField): SettingsValue {
  switch (f.type) {
    case 'boolean':
      return f.default ?? false
    case 'number':
      return f.default ?? f.min ?? 0
    case 'select':
      return f.default ?? f.options[0]?.value ?? ''
    case 'list':
      return f.default ?? []
    default:
      return f.default ?? ''
  }
}

/** Coerces a value to the field's type; returns undefined when it cannot be used. */
export function coerce(f: SettingsField, v: unknown): SettingsValue | undefined {
  switch (f.type) {
    case 'boolean':
      return typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : undefined
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
      if (!Number.isFinite(n)) return undefined
      return Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, n))
    }
    case 'select':
      return typeof v === 'string' && f.options.some((o) => o.value === v) ? v : undefined
    case 'list':
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined
    default:
      return typeof v === 'string' ? v : undefined
  }
}

/**
 * The effective config: stored values checked against the schema, defaults for the rest.
 * Keys the schema does not know are dropped, so a plugin always sees the shape it declared.
 */
export function resolveConfig(schema: SettingsSchema | undefined, stored: ConfigObject | undefined): ConfigObject {
  let out: ConfigObject = {}
  for (const f of schemaFields(schema)) {
    const v = coerce(f, getPath(stored, f.key))
    out = setPath(out, f.key, v === undefined ? defaultOf(f) : v)
  }
  return out
}

/**
 * Applies a patch of dotted keys to stored values. Unknown keys and values of the wrong
 * type are rejected with an error naming them; `null` resets a field to its default.
 */
export function applyPatch(schema: SettingsSchema | undefined, stored: ConfigObject, patch: Record<string, unknown>): ConfigObject {
  const fields = new Map(schemaFields(schema).map((f) => [f.key, f]))
  let out = structuredClone(stored)
  for (const [key, raw] of Object.entries(patch)) {
    const f = fields.get(key)
    if (!f) throw new Error(`Unknown setting "${key}"`)
    if (raw === null) {
      out = setPath(out, key, undefined)
      continue
    }
    const v = coerce(f, raw)
    if (v === undefined) throw new Error(`Invalid value for "${key}"`)
    out = setPath(out, key, v)
  }
  return out
}

/** Whether a node is shown for the given values. */
export function visible(node: { when?: Condition }, values: ConfigObject): boolean {
  if (!node.when) return true
  const v = getPath(values, node.when.key)
  const want = Array.isArray(node.when.equals) && !Array.isArray(v) ? node.when.equals : [node.when.equals]
  return want.some((w) => JSON.stringify(w) === JSON.stringify(v))
}

/**
 * Checks a schema that came from a plugin file. Returns a list of problems; empty when valid.
 * Duplicate keys and page ids, unknown node types and selects without options are reported.
 */
export function validateSchema(schema: unknown): string[] {
  const problems: string[] = []
  const keys = new Set<string>()
  const pages = new Set<string>()
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  const walk = (nodes: unknown, where: string) => {
    if (!Array.isArray(nodes)) return problems.push(`${where}: "children" must be an array`)
    nodes.forEach((n, i) => {
      const at = `${where}[${i}]`
      if (!isObj(n)) return problems.push(`${at}: must be an object`)
      if (typeof n.type !== 'string') return problems.push(`${at}: "type" is missing`)
      if (FIELD_TYPES.has(n.type)) {
        if (typeof n.key !== 'string' || !/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/.test(n.key)) problems.push(`${at}: invalid "key"`)
        else if (keys.has(n.key)) problems.push(`${at}: duplicate key "${n.key}"`)
        else keys.add(n.key)
        if (typeof n.title !== 'string') problems.push(`${at}: "title" is missing`)
        if (n.type === 'select' && (!Array.isArray(n.options) || !n.options.length)) problems.push(`${at}: a select needs "options"`)
        if (n.type === 'path' && n.pick !== 'file' && n.pick !== 'folder') problems.push(`${at}: "pick" must be "file" or "folder"`)
      } else if (n.type === 'group') walk(n.children, `${at}.children`)
      else if (n.type === 'page') {
        if (typeof n.id !== 'string' || !n.id) problems.push(`${at}: a page needs an "id"`)
        else if (pages.has(n.id)) problems.push(`${at}: duplicate page id "${n.id}"`)
        else pages.add(n.id)
        if (typeof n.title !== 'string') problems.push(`${at}: "title" is missing`)
        walk(n.children, `${at}.children`)
      } else if (n.type === 'tabs') {
        if (!Array.isArray(n.tabs) || !n.tabs.length) problems.push(`${at}: "tabs" must be a non-empty array`)
        else n.tabs.forEach((tab, j) => (isObj(tab) ? walk(tab.children, `${at}.tabs[${j}].children`) : problems.push(`${at}.tabs[${j}]: must be an object`)))
      } else problems.push(`${at}: unknown type "${n.type}"`)
    })
  }
  if (!isObj(schema)) return ['settings: must be an object']
  walk(schema.children, 'settings.children')
  return problems
}
