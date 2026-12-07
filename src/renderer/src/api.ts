import type { LaunchPlayApi } from '../../shared/api'
import { createMockBackend } from '../../shared/mock/backend'

declare global {
  interface Window {
    launchplay?: LaunchPlayApi
    launchplayHost?: { accentColor(): Promise<string | null>; pathForFile(file: File): string }
  }
}

/** Electron preload bridge, or the in-page mock when running in a plain browser. */
export const api: LaunchPlayApi = window.launchplay ?? createMockBackend('web')
export const isElectron = Boolean(window.launchplay)
