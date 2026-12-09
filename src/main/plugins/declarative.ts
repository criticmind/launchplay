import { stat } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import type { PluginDescriptor } from '../../shared/plugins'
import { getPath, validateSchema, type SettingsSchema } from '../../shared/settings-schema'
import type { Platform } from '../../shared/types'
import { installBuild } from '../backend/installer'
import { spawnTracked } from '../backend/launcher'
import type { LauncherPlugin, PluginContext } from './types'
import { firstCommand } from './util'

/**
 * External plugins described by a plugin.json, no code: they install builds the built-in way
 * and run them with a command template. Enough for emulators, DOSBox, ScummVM and similar.
 * Format: docs/plugins.md; examples: plugins/ in the repository.
 */

export const PLUGIN_FILE = 'plugin.json'

/** An argument: a template string, or arguments added only when a setting is set. */
export type ArgSpec = string | { if: string; equals?: string | number | boolean; args: string[] }

export interface RunSpec {
  /** Candidates, first found wins: absolute paths or names in PATH; templates allowed ("{config.binary}"). */
  command: string[]
  args: ArgSpec[]
  env?: Record<string, string>
}

export interface PluginFile extends PluginDescriptor {
  schema: 'launchplay.plugin/v1'
  run: RunSpec
}

export class PluginFileError extends Error {}

const ID = /^[a-z0-9][a-z0-9._-]{1,63}$/
const HOSTS: Platform[] = ['macos', 'windows', 'linux']

/** Validates a plugin.json. Throws PluginFileError naming the first problem found. */
export function parsePluginFile(data: unknown): PluginFile {
  const fail = (msg: string): never => {
    throw new PluginFileError(`plugin.json: ${msg}`)
  }
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  const strs = (v: unknown, what: string): string[] =>
    Array.isArray(v) && v.every((x) => typeof x === 'string' && x) ? (v as string[]) : fail(`"${what}" must be a list of strings`)
  if (!isObj(data)) return fail('expected a JSON object')
  if (data.schema !== 'launchplay.plugin/v1') fail('"schema" must be "launchplay.plugin/v1"')
  const id = typeof data.id === 'string' && ID.test(data.id) ? data.id : fail('"id" must be lowercase letters, digits, dots and dashes')
  if (id.startsWith('launchplay.')) fail('ids starting with "launchplay." are reserved for built-in plugins')
  const name = typeof data.name === 'string' && data.name.trim() ? data.name : fail('"name" is required')
  const platforms = strs(data.platforms, 'platforms')
  if (!platforms.length) fail('"platforms" must not be empty')
  const hosts = data.hosts === undefined ? undefined : strs(data.hosts, 'hosts')
  if (hosts?.some((h) => !HOSTS.includes(h as Platform))) fail('"hosts" may only list macos, windows and linux')
  const install = data.install === undefined ? ['archive', 'file'] : strs(data.install, 'install')
  if (install.some((m) => m !== 'archive' && m !== 'file')) fail('"install" may only list "archive" and "file"')

  const run = isObj(data.run) ? data.run : fail('"run" is required')
  const command = typeof run.command === 'string' ? [run.command] : strs(run.command, 'run.command')
  if (!command.length) fail('"run.command" must not be empty')
  const args: ArgSpec[] = []
  for (const a of Array.isArray(run.args) ? run.args : run.args === undefined ? [] : fail('"run.args" must be a list')) {
    if (typeof a === 'string') args.push(a)
    else if (isObj(a) && typeof a.if === 'string') {
      const eq = a.equals
      if (eq !== undefined && !['string', 'number', 'boolean'].includes(typeof eq)) fail('"run.args[].equals" must be a string, number or boolean')
      args.push({ if: a.if, args: strs(a.args, 'run.args[].args'), ...(eq !== undefined ? { equals: eq as string | number | boolean } : {}) })
    } else fail('"run.args" items must be strings or { "if": "<setting>", "args": [...] }')
  }
  let env: Record<string, string> | undefined
  if (run.env !== undefined) {
    if (!isObj(run.env) || !Object.values(run.env).every((v) => typeof v === 'string')) fail('"run.env" must map names to strings')
    env = run.env as Record<string, string>
  }

  let settings: SettingsSchema | undefined
  if (data.settings !== undefined) {
    const problems = validateSchema(data.settings)
    if (problems.length) fail(problems[0])
    settings = data.settings as SettingsSchema
  }
  const aliases = data.aliases === undefined ? undefined : strs(data.aliases, 'aliases')
  if (aliases?.some((a) => !ID.test(a))) fail('"aliases" must be lowercase names like "wine"')
  const opt = (k: string) => (typeof data[k] === 'string' && data[k] ? (data[k] as string) : undefined)
  return {
    schema: 'launchplay.plugin/v1',
    id,
    name,
    version: opt('version') ?? '0.0.0',
    description: opt('description'),
    author: opt('author'),
    homepage: opt('homepage'),
    platforms,
    hosts: hosts as Platform[] | undefined,
    installMethods: install,
    settings,
    ...(aliases?.length ? { aliases } : {}),
    run: { command, args, env }
  }
}

/** Values the templates can use: {game}, {installDir}, {gameId}, {pluginDir}, {pluginData}, {home}, {appData}, {documents}, {config.<key>}. */
type Vars = Record<string, string>

function valueText(v: unknown): string {
  if (Array.isArray(v)) return v.join(' ')
  return v === undefined || v === null || typeof v === 'object' ? '' : String(v)
}

export function expandTemplate(s: string, vars: Vars, ctx: Pick<PluginContext, 'config'>): string {
  return s.replace(/\{([A-Za-z][\w.-]*)\}/g, (m, k: string) => (k.startsWith('config.') ? valueText(getPath(ctx.config, k.slice(7))) : (vars[k] ?? m)))
}

/** Expands args; "{config.x}" alone where x is a list becomes one argument per item, and empty results are dropped. */
export function expandArgs(specs: ArgSpec[], vars: Vars, ctx: Pick<PluginContext, 'config'>): string[] {
  const out: string[] = []
  const add = (a: string) => {
    const whole = a.match(/^\{config\.([\w.-]+)\}$/)
    const v = whole ? getPath(ctx.config, whole[1]) : undefined
    if (Array.isArray(v)) out.push(...v.filter(Boolean))
    else {
      const s = expandTemplate(a, vars, ctx)
      if (s !== '') out.push(s)
    }
  }
  for (const spec of specs) {
    if (typeof spec === 'string') add(spec)
    else {
      const v = getPath(ctx.config, spec.if)
      const on = spec.equals !== undefined ? v === spec.equals : Array.isArray(v) ? v.length > 0 : Boolean(v)
      if (on) spec.args.forEach(add)
    }
  }
  return out
}

/** LP_ plus a name in upper case with non-alphanumerics as "_": "wine" → LP_WINE. */
export function envName(name: string): string {
  return `LP_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
}

/** Makes a LauncherPlugin out of a parsed plugin.json found in `dir`. */
export function declarativePlugin(file: PluginFile, dir: string): LauncherPlugin {
  const { schema: _schema, run, ...descriptor } = file
  const baseVars = (ctx: PluginContext): Vars => ({ ...ctx.host.dirs, pluginDir: dir, pluginData: ctx.dataDir })
  const command = (ctx: PluginContext) =>
    firstCommand(run.command.map((c) => expandTemplate(c, baseVars(ctx), ctx).trim()).filter(Boolean))

  return {
    descriptor,
    async check(ctx) {
      if (await command(ctx)) return { state: 'ready' }
      const names = run.command.map((c) => expandTemplate(c, baseVars(ctx), ctx).trim()).filter(Boolean)
      return { state: 'unavailable', message: `Not found: ${names[0] ?? run.command[0]}. Install it or set its path in the plugin settings.` }
    },
    async install(job) {
      await installBuild(job)
    },
    async launch(job, ctx) {
      const cmd = await command(ctx)
      if (!cmd) throw new Error(`${descriptor.name}: the program to run games with is not found`)
      const game = isAbsolute(job.executable) ? job.executable : join(job.installDir, job.executable)
      try {
        await stat(game)
      } catch {
        throw new Error(`Game file not found: ${game}`)
      }
      const vars: Vars = { ...baseVars(ctx), game, installDir: job.installDir, gameId: job.game.id }
      const args = [...expandArgs(run.args, vars, ctx), ...job.args]
      const env = Object.fromEntries(Object.entries(run.env ?? {}).map(([k, v]) => [k, expandTemplate(v, vars, ctx)]))
      return spawnTracked(cmd, args, { cwd: job.cwd ?? dirname(game), env: { ...process.env, ...job.env, ...env } })
    },
    /** For a game's script that `requires` this plugin: LP_<ALIAS> (and LP_<ID>) point to the program it found. */
    async environment(_job, ctx) {
      const cmd = await command(ctx)
      if (!cmd) throw new Error(`${descriptor.name}: the program is not found`)
      return Object.fromEntries([descriptor.id, ...(descriptor.aliases ?? [])].map((n) => [envName(n), cmd]))
    }
  }
}
