import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { decodeShareText, isPeerId } from '../../../shared/share'
import { createDiskBackend, type DiskBackend } from '../disk'
import type { Fetcher } from '../net'
import { Peers, verifyShare, type SecretBox } from '../peers'
import { Storage } from '../storage'
import { fileFetch, repoRoot, tempDir } from './helpers'

/** Serves raw.githubusercontent.com/criticmind/launchplay/<ref>/… from this checkout. */
const repoFetch: Fetcher = (url, init) => {
  const m = url.match(/^https:\/\/raw\.githubusercontent\.com\/criticmind\/launchplay\/[^/]+\/(.*)$/)
  return fileFetch(m ? pathToFileURL(join(repoRoot, decodeURIComponent(m[1]))).href : url, init)
}
const CATALOG = 'https://raw.githubusercontent.com/criticmind/launchplay/main/catalog/test/catalog.json'

/** Reversible stand-in for the OS keychain. */
const box: SecretBox = {
  available: () => true,
  encrypt: (s) => Buffer.from(`box:${s}`),
  decrypt: (b) => b.toString().replace(/^box:/, '')
}

describe('friends: identity and shares', () => {
  let tmp: { path: string; cleanup(): Promise<void> }
  let backends: DiskBackend[]

  beforeEach(async () => {
    tmp = await tempDir()
    backends = []
  })
  afterEach(async () => {
    backends.forEach((b) => b.close())
    await tmp.cleanup()
  })

  const backend = async (dir = 'data') => {
    const b = createDiskBackend({ dataDir: join(tmp.path, dir), platform: 'linux', arch: 'x64', fetch: repoFetch, syncAfterMs: Infinity, refreshTickMs: 0, secretBox: box, dirs: { home: tmp.path, appData: join(tmp.path, 'appdata'), documents: tmp.path } })
    backends.push(b)
    await b.ready
    return b
  }

  it('makes a key once and keeps it, encrypted with the keychain', async () => {
    const storage = new Storage(join(tmp.path, 'data'))
    const a = await new Peers(storage, box).identity()
    expect(isPeerId(a.peerId)).toBe(true)
    const stored = JSON.parse(await readFile(storage.path('peers', 'identity.json'), 'utf8'))
    expect(stored).toMatchObject({ peerId: a.peerId, protected: true })
    expect(Buffer.from(stored.secret, 'base64').toString()).toMatch(/^box:/)
    const again = await new Peers(storage, box).identity()
    expect(again.peerId).toBe(a.peerId)
  })

  it('refuses a key file that does not match its id', async () => {
    const storage = new Storage(join(tmp.path, 'data'))
    await new Peers(storage).identity()
    const file = storage.path('peers', 'identity.json')
    const stored = JSON.parse(await readFile(file, 'utf8'))
    await writeFile(file, JSON.stringify({ ...stored, peerId: 'y'.repeat(52) }))
    await expect(new Peers(storage).identity()).rejects.toThrow('damaged')
  })

  it('shares links to catalogs and games, signed, and opens them on another launcher', async () => {
    const b = await backend()
    await b.updateSettings({ social: { displayName: 'Anna', shareLibraryWithFriends: false } })
    const src = await b.addCatalog(CATALOG)
    const cat = await b.getCatalog(src.id)
    const gameId = cat!.games[0].id
    await b.addFromCatalog(src.id, gameId)

    const { share, link, skipped } = await b.createShare()
    expect(skipped).toBe(0)
    expect(share.from).toEqual({ peerId: (await b.getIdentity()).peerId, displayName: 'Anna' })
    expect(share.catalogs).toEqual([{ url: CATALOG, name: src.name }])
    expect(share.games).toEqual([expect.objectContaining({ link: { url: CATALOG, gameId } })])
    expect(verifyShare(share)).toBe(true)

    const other = await backend('other')
    const opened = await other.openShare(link)
    expect(opened.verified).toBe(true)
    expect(opened.share).toEqual(share)

    // Games of the share are added by their own links, like any game of a catalog that is not connected.
    const added = await other.addFromLink(opened.share.games[0].link)
    expect(added.manifest.id).toBe(gameId)
  })

  it('tells when a share was changed after signing', async () => {
    const b = await backend()
    const { share } = await b.createShare()
    const forged = { ...share, catalogs: [{ url: 'https://evil.example/catalog.json', name: 'Evil' }] }
    const file = join(tmp.path, 'forged.lpshare')
    await writeFile(file, JSON.stringify(forged))
    const opened = await b.openShare(file)
    expect(opened.verified).toBe(false)
    expect(opened.share.catalogs[0].url).toBe('https://evil.example/catalog.json')
    expect(await decodeShareText(JSON.stringify(share))).toEqual(share)
  })

  it('leaves out games from disk and catalogs from local files', async () => {
    const b = await backend()
    await b.addCatalog(pathToFileURL(join(repoRoot, 'catalog', 'test', 'catalog.json')).href)
    const { share } = await b.createShare()
    expect(share.catalogs).toEqual([])
  })
})
