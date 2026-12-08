import type { LaunchPlayApi } from '../../shared/api'
import { createMockBackend } from '../../shared/mock/backend'

declare global {
  interface Window {
    launchplay?: LaunchPlayApi
    launchplayHost?: { accentColor(): Promise<string | null>; pathForFile(file: File): string }
  }
}

/** Electron wraps errors from main as "Error invoking remote method '…': Error: <message>". */
function cleanErrors(api: LaunchPlayApi): LaunchPlayApi {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(api) as (keyof LaunchPlayApi)[]) {
    const fn = api[key] as (...a: unknown[]) => unknown
    out[key] =
      key === 'onEvent'
        ? fn
        : (...args: unknown[]) =>
            (fn(...args) as Promise<unknown>).catch((e: unknown) => {
              const msg = e instanceof Error ? e.message : String(e)
              throw new Error(msg.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ''))
            })
  }
  return out as unknown as LaunchPlayApi
}

/** Electron preload bridge, or the in-page mock when running in a plain browser. */
export const api: LaunchPlayApi = window.launchplay ? cleanErrors(window.launchplay) : createMockBackend('web')
export const isElectron = Boolean(window.launchplay)

/** Sample catalog published from this repository. */
export const DEMO_CATALOG_URL = 'https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/demo/catalog.json'

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
