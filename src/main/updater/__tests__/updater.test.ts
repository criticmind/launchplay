import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../../../shared/updates'
import type { ApplyHost, InstallTarget } from '../apply'
import { createUpdater, type UpdaterOptions } from '..'

const PAYLOAD = Buffer.from('new AppImage build')
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const ASSET = 'LaunchPlay-0.2.0-linux-x86_64.AppImage'

function releases(checksum = sha(PAYLOAD)) {
  return [
    {
      tag_name: 'v0.2.0',
      name: 'LaunchPlay 0.2.0',
      body: '## Fixes',
      html_url: 'https://github.com/o/r/releases/tag/v0.2.0',
      published_at: '2026-12-17T10:00:00Z',
      assets: [
        { name: ASSET, size: PAYLOAD.length, browser_download_url: `https://dl/${ASSET}` },
        { name: 'SHA256SUMS.txt', size: 100, browser_download_url: 'https://dl/SHA256SUMS.txt' }
      ],
      sums: `${checksum}  ${ASSET}\n`
    }
  ]
}

describe('updater', () => {
  let dir: string
  let appImage: string
  let statuses: UpdateStatus[]
  let apply: ReturnType<typeof vi.fn<(target: InstallTarget, file: string, host: ApplyHost) => Promise<void>>>

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'lp-updater-'))
    appImage = join(dir, 'LaunchPlay.AppImage')
    await writeFile(appImage, 'old build')
    statuses = []
    apply = vi.fn<(target: InstallTarget, file: string, host: ApplyHost) => Promise<void>>(async () => {})
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  function make(opts: { checksum?: string; status?: number; packaged?: boolean } = {}) {
    const list = releases(opts.checksum)
    const fetch: UpdaterOptions['fetch'] = async (url) => {
      if (url.startsWith('https://api.github.com/repos/o/r/releases')) return new Response(JSON.stringify(list), { status: opts.status ?? 200 })
      if (url === `https://dl/${ASSET}`) return new Response(PAYLOAD, { headers: { 'content-length': String(PAYLOAD.length) } })
      if (url === 'https://dl/SHA256SUMS.txt') return new Response(list[0].sums)
      return new Response('nope', { status: 404 })
    }
    return createUpdater({
      repo: 'o/r',
      currentVersion: '0.1.0',
      platform: 'linux',
      arch: 'x64',
      packaged: opts.packaged ?? true,
      exePath: '/opt/launchplay/launchplay',
      env: { APPIMAGE: appImage },
      fetch,
      settings: async () => ({ autoCheck: true, prerelease: false }),
      onChange: (s) => statuses.push(s),
      host: { tempDir: dir, quit: () => {}, relaunch: () => {} },
      apply
    })
  }

  it('finds a newer release and the installer for this system', async () => {
    const status = await make().checkForUpdates()
    expect(status.latest).toMatchObject({ version: '0.2.0', notes: '## Fixes' })
    expect(status.install).toMatchObject({ mode: 'auto', asset: { name: ASSET } })
    expect(status.phase).toEqual({ kind: 'idle' })
    expect(statuses[0].phase.kind).toBe('checking')
  })

  it('downloads, verifies and hands the file over to the installer', async () => {
    const u = make()
    await u.checkForUpdates()
    await u.installUpdate()
    expect(apply).toHaveBeenCalledOnce()
    const [target, file] = apply.mock.calls[0]
    expect(target).toEqual({ kind: 'appimage', path: appImage })
    expect(await readFile(file)).toEqual(PAYLOAD)
    const kinds = statuses.map((s) => s.phase.kind)
    expect(kinds).toContain('downloading')
    expect(kinds.at(-1)).toBe('installing')
  })

  it('refuses a download whose checksum does not match', async () => {
    const u = make({ checksum: 'f'.repeat(64) })
    await u.checkForUpdates()
    await u.installUpdate()
    expect(apply).not.toHaveBeenCalled()
    expect((await u.getUpdateStatus()).phase).toMatchObject({ kind: 'error', during: 'install', message: expect.stringContaining('checksum') })
  })

  it('offers only the release page when running from source', async () => {
    const u = make({ packaged: false })
    expect((await u.checkForUpdates()).install).toEqual({ mode: 'manual', reason: 'dev' })
    await expect(u.installUpdate()).rejects.toThrow('No update to install')
  })

  it('reports a failed check without losing what it knew', async () => {
    const status = await make({ status: 404 }).checkForUpdates()
    expect(status.latest).toBeNull()
    expect(status.phase).toMatchObject({ kind: 'error', during: 'check' })
    expect(status.lastCheckedAt).not.toBeNull()
  })
})
