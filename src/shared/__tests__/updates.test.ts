import { describe, expect, it } from 'vitest'
import { compareVersions, parseChecksums, pickLatestRelease, pickUpdateAsset, type GitHubRelease, type ReleaseAsset } from '../updates'

const release = (tag: string, extra: Partial<GitHubRelease> = {}): GitHubRelease => ({
  tag_name: tag,
  html_url: `https://github.com/o/r/releases/tag/${tag}`,
  body: `notes ${tag}`,
  assets: [],
  ...extra
})

describe('compareVersions', () => {
  it('orders by semver rules', () => {
    const sorted = ['1.0.0', '0.10.0', '0.2.0', '1.0.0-beta.2', '1.0.0-beta.10', '1.0.0-alpha', 'v0.9.1'].sort(compareVersions)
    expect(sorted).toEqual(['0.2.0', 'v0.9.1', '0.10.0', '1.0.0-alpha', '1.0.0-beta.2', '1.0.0-beta.10', '1.0.0'])
  })
  it('treats equal versions with or without v as equal', () => {
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0)
  })
})

describe('pickLatestRelease', () => {
  const releases = [release('v0.3.0-beta.1', { prerelease: true }), release('v0.2.1'), release('v0.2.0'), release('v0.4.0', { draft: true }), release('nightly')]

  it('picks the newest stable release above the running version', () => {
    expect(pickLatestRelease(releases, '0.1.0', { prerelease: false })).toMatchObject({ version: '0.2.1', tag: 'v0.2.1', notes: 'notes v0.2.1', name: 'LaunchPlay 0.2.1' })
  })
  it('offers pre-releases when asked, or when running one', () => {
    expect(pickLatestRelease(releases, '0.1.0', { prerelease: true })?.version).toBe('0.3.0-beta.1')
    expect(pickLatestRelease(releases, '0.3.0-alpha.1', { prerelease: false })?.version).toBe('0.3.0-beta.1')
  })
  it('returns null when up to date', () => {
    expect(pickLatestRelease(releases, '0.2.1', { prerelease: false })).toBeNull()
  })
})

describe('pickUpdateAsset', () => {
  const asset = (name: string): ReleaseAsset => ({ name, url: `https://x/${name}`, size: 1 })
  const assets = [
    'LaunchPlay-0.2.0-macos-universal.dmg',
    'LaunchPlay-0.2.0-macos-universal.zip',
    'LaunchPlay-0.2.0-windows-setup.exe',
    'LaunchPlay-0.2.0-linux-x86_64.AppImage',
    'LaunchPlay-0.2.0-linux-x64.tar.gz',
    'SHA256SUMS.txt'
  ].map(asset)

  it('picks the installer each system can apply by itself', () => {
    expect(pickUpdateAsset(assets, 'darwin', 'arm64')?.name).toBe('LaunchPlay-0.2.0-macos-universal.zip')
    expect(pickUpdateAsset(assets, 'win32', 'x64')?.name).toBe('LaunchPlay-0.2.0-windows-setup.exe')
    expect(pickUpdateAsset(assets, 'linux', 'x64')?.name).toBe('LaunchPlay-0.2.0-linux-x86_64.AppImage')
    expect(pickUpdateAsset(assets, 'linux', 'arm64')).toBeNull()
  })
})

describe('parseChecksums', () => {
  it('reads sha256sum output', () => {
    const a = 'a'.repeat(64)
    const b = 'B'.repeat(64)
    const sums = parseChecksums(`${a}  LaunchPlay-0.2.0-windows-setup.exe\r\n${b} *SHA256SUMS.txt\n\nbroken line`)
    expect([...sums]).toEqual([
      ['LaunchPlay-0.2.0-windows-setup.exe', a],
      ['SHA256SUMS.txt', 'b'.repeat(64)]
    ])
  })
})
