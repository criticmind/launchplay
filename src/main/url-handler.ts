import { execFile } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Makes LaunchPlay the handler of `<scheme>://` links on Linux.
 *
 * Electron's setAsDefaultProtocolClient needs a .desktop file that an installer put in place,
 * and an AppImage or a .tar.gz has none. So a hidden .desktop entry is written to
 * ~/.local/share/applications (pointing at the AppImage or the binary, which the updater
 * replaces in place) and registered with xdg-mime. Errors are ignored: links are a convenience.
 */
export async function registerLinuxUrlHandler(opts: { scheme: string; exec: string; home: string }): Promise<void> {
  const dir = join(opts.home, '.local', 'share', 'applications')
  const name = `${opts.scheme}-url-handler.desktop`
  const file = join(dir, name)
  const content = desktopEntry(opts.scheme, opts.exec)
  try {
    const old = await readFile(file, 'utf8').catch(() => '')
    if (old !== content) {
      await mkdir(dir, { recursive: true })
      await writeFile(file, content)
      execFile('update-desktop-database', [dir], () => {})
    }
    execFile('xdg-mime', ['default', name, `x-scheme-handler/${opts.scheme}`], () => {})
  } catch {
    // Read-only home or no desktop environment: links just do not open the app.
  }
}

/** A hidden desktop entry that opens `scheme` links with `exec`. */
export function desktopEntry(scheme: string, exec: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=LaunchPlay',
    'Comment=Opens LaunchPlay links',
    `Exec=${quoteExec(exec)} %u`,
    'Terminal=false',
    'NoDisplay=true',
    `MimeType=x-scheme-handler/${scheme};`,
    ''
  ].join('\n')
}

/** Quotes a path for the Exec key (Desktop Entry spec: double quotes, escaped " ` $ \). */
export function quoteExec(path: string): string {
  // Quoting needs a backslash before the character, and the key's own escaping doubles that backslash.
  const escaped = path.replace(/[\\"`$]/g, (c) => (c === '\\' ? '\\\\\\\\' : `\\\\${c}`))
  return `"${escaped}"`
}
