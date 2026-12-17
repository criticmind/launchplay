import { homedir } from 'node:os'
import { join } from 'node:path'

/** Well-known folders that manifest paths can refer to: {home}, {appData}, {documents}, {installDir}. */
export interface KnownDirs {
  home: string
  appData: string
  documents: string
}

export function defaultDirs(platform: NodeJS.Platform, env: NodeJS.ProcessEnv = process.env): KnownDirs {
  const home = homedir()
  const appData =
    platform === 'win32'
      ? (env.APPDATA ?? join(home, 'AppData', 'Roaming'))
      : platform === 'darwin'
        ? join(home, 'Library', 'Application Support')
        : (env.XDG_CONFIG_HOME ?? join(home, '.config'))
  return { home, appData, documents: join(home, 'Documents') }
}

/**
 * Substitutes {home}, {appData}, {documents} and {installDir}, and the `extra` variables given
 * (an update command gets {version} and {previousVersion}). Unknown variables are left as is.
 */
export function expandVars(s: string, dirs: KnownDirs & { installDir?: string }, extra: Record<string, string> = {}): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => {
    if (k === 'home' || k === 'appData' || k === 'documents' || k === 'installDir') return dirs[k] ?? m
    return Object.hasOwn(extra, k) ? extra[k] : m
  })
}
