import { describe, expect, it } from 'vitest'
import { canonicalJson, decodeShareText, encodeShareLink, isPeerId, isShareFile, isShareText, parseShare, publicUrl, SHARE_LINK_PREFIX, z32decode, z32encode } from '../share'
import type { LibraryShare } from '../types'

const PEER = z32encode(Uint8Array.from({ length: 32 }, (_, i) => i * 7))

const share: LibraryShare = {
  schema: 'launchplay.share/v1',
  from: { peerId: PEER, displayName: 'Anna' },
  createdAt: '2026-12-17T10:00:00.000Z',
  catalogs: [{ url: 'https://games.example/catalog.json', name: 'Example' }],
  games: [{ link: { url: 'https://games.example/catalog.json', gameId: 'dev.example.game' }, title: 'Game', genres: ['action'] }],
  signature: 'sig'
}

describe('library shares', () => {
  it('encodes peer ids as z-base-32 and back', () => {
    const bytes = Uint8Array.from({ length: 32 }, (_, i) => 255 - i)
    const id = z32encode(bytes)
    expect(id).toHaveLength(52)
    expect(isPeerId(id)).toBe(true)
    expect([...z32decode(id)]).toEqual([...bytes])
    expect(isPeerId('k7f3…q2ma')).toBe(false)
  })

  it('signs the same bytes whatever the key order', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: undefined } })).toBe('{"a":{"d":[1,{"y":2,"z":1}]},"b":1}')
  })

  it('takes secrets out of shared links', () => {
    expect(publicUrl('https://raw.githubusercontent.com/o/r/main/catalog.json?token=ABC&x=1')).toBe('https://raw.githubusercontent.com/o/r/main/catalog.json?x=1')
    expect(publicUrl('https://user:pass@games.example/c.json')).toBe('https://games.example/c.json')
    expect(publicUrl('https://games.example/c.json?access_token=1&api_key=2')).toBe('https://games.example/c.json')
    expect(publicUrl('owner/repo/games/x@main')).toBe('owner/repo/games/x@main')
    expect(publicUrl('file:///home/me/catalog.json')).toBeNull()
    expect(publicUrl('/home/me/catalog.json')).toBeNull()
  })

  it('round-trips through a link and through JSON', async () => {
    const link = await encodeShareLink(share)
    expect(link.startsWith(SHARE_LINK_PREFIX)).toBe(true)
    expect(isShareText(link)).toBe(true)
    expect(await decodeShareText(link)).toEqual(share)
    expect(await decodeShareText(JSON.stringify(share))).toEqual(share)
    expect(isShareFile('/tmp/Anna.lpshare')).toBe(true)
    expect(isShareText('https://games.example/catalog.json')).toBe(false)
  })

  it('rejects damaged links and foreign documents', async () => {
    await expect(decodeShareText(`${SHARE_LINK_PREFIX}not-really`)).rejects.toThrow('damaged')
    await expect(decodeShareText('{"games":[]}')).rejects.toThrow('not a LaunchPlay library share')
    expect(() => parseShare({ ...share, from: { peerId: 'nope', displayName: 'x' } })).toThrow('who made it')
  })

  it('drops entries with local or broken links', () => {
    const parsed = parseShare({ ...share, catalogs: [...share.catalogs, { url: 'file:///x.json', name: 'Local' }], games: [...share.games, { link: { url: '/home/me/game' }, title: 'Local' }, { title: 'No link' }] })
    expect(parsed.catalogs).toHaveLength(1)
    expect(parsed.games).toHaveLength(1)
  })
})
