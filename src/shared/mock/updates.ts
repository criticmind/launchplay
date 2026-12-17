import type { UpdaterApi } from '../api'
import type { UpdateStatus } from '../updates'

/** Version the mock pretends to run; the mock "finds" MOCK_RELEASE above it. */
const MOCK_CURRENT = '0.1.0'

const MOCK_NOTES = `## Highlights

- **Automatic updates**: LaunchPlay finds new versions on GitHub and installs them in one click.
- Retro games: more emulator cores and gamepad layouts.
- Catalogs load faster and show their game count right away.

## Fixes

- Uninstalling a game no longer forgets its save backups.
- The library search keeps its text after opening a game.

**Full Changelog**: https://github.com/criticmind/launchplay/compare/v0.1.0...v0.2.0`

/** Simulated updater for the in-browser UI and LAUNCHPLAY_MOCK=1: one release, a fake download. */
export function createMockUpdater(emit: (status: UpdateStatus) => void): UpdaterApi {
  const asset = { name: 'LaunchPlay-0.2.0-macos-universal.zip', url: 'https://github.com/criticmind/launchplay/releases/download/v0.2.0/LaunchPlay-0.2.0-macos-universal.zip', size: 248_000_000 }
  let status: UpdateStatus = {
    currentVersion: MOCK_CURRENT,
    latest: {
      version: '0.2.0',
      tag: 'v0.2.0',
      name: 'LaunchPlay 0.2.0',
      notes: MOCK_NOTES,
      publishedAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
      url: 'https://github.com/criticmind/launchplay/releases/tag/v0.2.0',
      prerelease: false,
      assets: [asset]
    },
    install: { mode: 'auto', asset },
    phase: { kind: 'idle' },
    lastCheckedAt: new Date().toISOString()
  }
  const set = (patch: Partial<UpdateStatus>) => {
    status = { ...status, ...patch }
    emit(structuredClone(status))
  }

  return {
    async getUpdateStatus() {
      return structuredClone(status)
    },
    async checkForUpdates() {
      set({ phase: { kind: 'checking' } })
      await new Promise((r) => setTimeout(r, 700))
      set({ phase: { kind: 'idle' }, lastCheckedAt: new Date().toISOString() })
      return structuredClone(status)
    },
    async installUpdate() {
      const latest = status.latest
      if (!latest || status.phase.kind === 'downloading' || status.phase.kind === 'installing') return
      const total = asset.size
      let received = 0
      const timer = setInterval(() => {
        received = Math.min(total, received + total / 40)
        set({ phase: { kind: 'downloading', progress: received / total, receivedBytes: received, totalBytes: total } })
        if (received < total) return
        clearInterval(timer)
        set({ phase: { kind: 'installing' } })
        // A real update restarts the app here; the mock just becomes the new version.
        setTimeout(() => set({ currentVersion: latest.version, latest: null, install: null, phase: { kind: 'idle' } }), 2500)
      }, 250)
    }
  }
}
