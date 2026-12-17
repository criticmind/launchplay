import { join } from 'node:path'
import createTestnet from 'hyperdht/testnet'
import { afterEach, describe, expect, it } from 'vitest'
import { createDiskBackend, type DiskBackend } from '../disk'
import { fileFetch, tempDir } from './helpers'

const until = async (check: () => Promise<boolean>, ms = 20_000) => {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 100))
  }
}

describe('friends: direct connections', () => {
  const cleanup: (() => Promise<void> | void)[] = []
  afterEach(async () => {
    const list = cleanup.splice(0)
    while (list.length) await list.pop()!()
  })

  it('asks to be added back, then connects both friends', { timeout: 60_000 }, async () => {
    const testnet = await createTestnet(3)
    cleanup.push(() => testnet.destroy())
    const tmp = await tempDir()
    cleanup.push(() => tmp.cleanup())
    const backend = async (name: string) => {
      const b: DiskBackend = createDiskBackend({
        dataDir: join(tmp.path, name),
        platform: 'linux',
        arch: 'x64',
        fetch: fileFetch,
        refreshTickMs: 0,
        dirs: { home: tmp.path, appData: tmp.path, documents: tmp.path },
        p2p: { dht: { bootstrap: testnet.bootstrap, host: '127.0.0.1', ephemeral: true }, dialIntervalMs: 300 }
      })
      cleanup.push(() => b.close())
      await b.ready
      await b.updateSettings({ social: { displayName: name, showLibrary: true, showNowPlaying: false, directConnections: true, localNetwork: false } })
      return b
    }
    const anna = await backend('Anna')
    const boris = await backend('Boris')
    const annaId = (await anna.getIdentity()).peerId
    const borisId = (await boris.getIdentity()).peerId

    // Anna adds Boris: Boris gets a request, Anna sees that Boris has not added her yet.
    await anna.addFriend(await boris.getInvite())
    await until(async () => (await boris.listFriendRequests()).some((r) => r.peerId === annaId))
    expect((await boris.listFriendRequests())[0]).toMatchObject({ peerId: annaId, displayName: 'Anna' })
    await until(async () => (await anna.listFriends())[0]?.awaiting === true)

    // Boris accepts: both are online.
    await boris.acceptFriendRequest(annaId)
    await until(async () => (await anna.listFriends())[0]?.online === true && (await boris.listFriends())[0]?.online === true)
    expect(await boris.listFriendRequests()).toEqual([])
    expect((await anna.listFriends())[0]).toMatchObject({ peerId: borisId, displayName: 'Boris', online: true })
    expect((await anna.listFriends())[0].awaiting).toBeUndefined()

    // Connected friends get each other's library, and a library that stops being shared is dropped.
    await until(async () => (await anna.friendLibrary(borisId)) !== null && (await boris.friendLibrary(annaId)) !== null)
    expect((await anna.friendLibrary(borisId))?.verified).toBe(true)
    await boris.updateSettings({ social: { displayName: 'Boris', showLibrary: false, showNowPlaying: false, directConnections: true, localNetwork: false } })
    await until(async () => (await anna.friendLibrary(borisId)) === null)

    // A new name reaches friends.
    await boris.updateSettings({ social: { displayName: 'Борис', showLibrary: false, showNowPlaying: false, directConnections: true, localNetwork: false } })
    await until(async () => (await anna.listFriends())[0]?.displayName === 'Борис')

    // Turning direct connections off takes Boris offline for Anna.
    await boris.updateSettings({ social: { displayName: 'Борис', showLibrary: false, showNowPlaying: false, directConnections: false, localNetwork: false } })
    await until(async () => (await anna.listFriends())[0]?.online === false)
  })
})
