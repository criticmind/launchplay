import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { access, chmod, mkdtemp, readdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { ManualReason } from '../../shared/updates'

/**
 * Where the running LaunchPlay lives and how a new version replaces it.
 * - mac: the .app bundle is swapped for the one from the release zip by a small script after LaunchPlay quits.
 * - windows: the NSIS installer runs silently over the installed app and starts it again.
 * - appimage: the AppImage file is replaced in place and started again.
 */
export type InstallTarget =
  | { kind: 'mac'; bundle: string }
  | { kind: 'windows' }
  | { kind: 'appimage'; path: string }
  | { kind: 'manual'; reason: ManualReason }

export interface TargetInput {
  platform: NodeJS.Platform
  /** Running from an installed build, not from source. */
  packaged: boolean
  /** process.execPath */
  exePath: string
  env: NodeJS.ProcessEnv
}

const writable = (path: string) =>
  access(path, constants.W_OK).then(
    () => true,
    () => false
  )

export async function detectInstallTarget({ platform, packaged, exePath, env }: TargetInput): Promise<InstallTarget> {
  if (!packaged) return { kind: 'manual', reason: 'dev' }
  if (platform === 'darwin') {
    // .../LaunchPlay.app/Contents/MacOS/LaunchPlay
    const bundle = resolve(exePath, '..', '..', '..')
    if (!bundle.endsWith('.app')) return { kind: 'manual', reason: 'no-asset' }
    // Opened straight from Downloads, macOS runs a read-only copy (App Translocation).
    if (bundle.includes('/AppTranslocation/')) return { kind: 'manual', reason: 'not-writable' }
    if (!(await writable(bundle)) || !(await writable(dirname(bundle)))) return { kind: 'manual', reason: 'not-writable' }
    return { kind: 'mac', bundle }
  }
  if (platform === 'win32') return { kind: 'windows' }
  if (platform === 'linux') {
    const appImage = env.APPIMAGE
    // tar.gz builds and distro packages are updated by hand or by the package manager.
    if (!appImage) return { kind: 'manual', reason: 'no-asset' }
    if (!(await writable(dirname(appImage)))) return { kind: 'manual', reason: 'not-writable' }
    return { kind: 'appimage', path: appImage }
  }
  return { kind: 'manual', reason: 'no-asset' }
}

/** Where to save the downloaded file: next to the AppImage (so the swap is a rename), else the temp folder. */
export function downloadPath(target: InstallTarget, tempDir: string, version: string, assetName: string): string {
  if (target.kind === 'appimage') return `${target.path}.update`
  return join(tempDir, 'launchplay-updates', version, assetName)
}

export interface ApplyHost {
  tempDir: string
  /** Quits LaunchPlay (the installer or script takes over). */
  quit(): void
  /** Starts `execPath` again once LaunchPlay has quit. */
  relaunch(execPath: string): void
}

/** Swaps the app bundle once the old process is gone, then opens the new one. Arguments: pid, old bundle, new bundle, staging folder. */
const MAC_SWAP_SCRIPT = `#!/bin/sh
PID="$1"; OLD="$2"; NEW="$3"; STAGE="$4"
while kill -0 "$PID" 2>/dev/null; do sleep 0.2; done
xattr -dr com.apple.quarantine "$NEW" 2>/dev/null
if mv "$OLD" "$OLD.lp-old"; then
  if mv "$NEW" "$OLD"; then rm -rf "$OLD.lp-old"; else mv "$OLD.lp-old" "$OLD"; fi
fi
rm -rf "$STAGE"
open "$OLD"
`

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((ok, fail) => {
    const p = spawn(cmd, args, { stdio: 'ignore' })
    p.on('error', fail)
    p.on('exit', (code) => (code === 0 ? ok() : fail(new Error(`${cmd} exited with code ${code}`))))
  })
}

/** Installs the downloaded (and verified) file and quits LaunchPlay. */
export async function applyUpdate(target: InstallTarget, file: string, host: ApplyHost): Promise<void> {
  switch (target.kind) {
    case 'mac': {
      const stage = await mkdtemp(join(host.tempDir, 'launchplay-update-'))
      // ditto keeps the bundle's symlinks and permissions, unlike most zip tools.
      await run('/usr/bin/ditto', ['-x', '-k', file, stage])
      const app = (await readdir(stage)).find((n) => n.endsWith('.app'))
      if (!app) throw new Error('The update archive has no .app inside')
      const script = join(stage, 'swap.sh')
      await writeFile(script, MAC_SWAP_SCRIPT, { mode: 0o755 })
      spawn('/bin/sh', [script, String(process.pid), target.bundle, join(stage, app), stage], { detached: true, stdio: 'ignore' }).unref()
      host.quit()
      return
    }
    case 'windows': {
      // electron-builder's NSIS installer: /S = silent, --updated keeps the install folder, --force-run starts the app after.
      spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref()
      host.quit()
      return
    }
    case 'appimage': {
      await chmod(file, 0o755)
      // Replacing a running file is safe on Linux: the old process keeps its open copy.
      await rename(file, target.path)
      host.relaunch(target.path)
      host.quit()
      return
    }
    case 'manual':
      throw new Error('This copy of LaunchPlay cannot update itself')
  }
}
