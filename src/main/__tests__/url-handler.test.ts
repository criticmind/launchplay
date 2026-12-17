import { describe, expect, it } from 'vitest'
import { desktopEntry, quoteExec } from '../url-handler'

describe('Linux url handler', () => {
  it('writes a hidden entry for the scheme', () => {
    const entry = desktopEntry('launchplay', '/home/me/Apps/LaunchPlay.AppImage')
    expect(entry).toContain('Exec="/home/me/Apps/LaunchPlay.AppImage" %u\n')
    expect(entry).toContain('MimeType=x-scheme-handler/launchplay;\n')
    expect(entry).toContain('NoDisplay=true\n')
  })

  it('escapes the path as the Desktop Entry spec asks', () => {
    expect(quoteExec('/a b/c')).toBe('"/a b/c"')
    expect(quoteExec('/a"$`b')).toBe('"/a\\\\"\\\\$\\\\`b"')
    expect(quoteExec('/a\\b')).toBe('"/a\\\\\\\\b"')
  })
})
