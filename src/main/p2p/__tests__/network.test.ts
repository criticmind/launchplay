import { randomBytes } from 'node:crypto'
import createTestnet from 'hyperdht/testnet'
import { afterEach, describe, expect, it } from 'vitest'
import { FriendNetwork, type NetworkHooks } from '../network'
import { peersInResponse, serviceRecords } from '../lan'
import type { WireMessage } from '../wire'

type Log = { online: string[]; offline: string[]; requests: string[]; awaiting: [string, boolean][]; messages: [string, WireMessage][] }

function peer(name: string, friends: Set<string>, bootstrap: { host: string; port: number }[], lan = false) {
  const log: Log = { online: [], offline: [], requests: [], awaiting: [], messages: [] }
  const hooks: NetworkHooks = {
    name: () => name,
    isFriend: (id) => friends.has(id),
    friends: () => [...friends],
    onOnline: (id) => log.online.push(id),
    onOffline: (id) => log.offline.push(id),
    onRequest: (id) => log.requests.push(id),
    onAwaiting: (id, a) => log.awaiting.push([id, a]),
    onMessage: (id, m) => log.messages.push([id, m])
  }
  const net = new FriendNetwork({ seed: randomBytes(32), hooks, lan, dht: { bootstrap, host: '127.0.0.1', ephemeral: true }, dialIntervalMs: 200 })
  return { net, log, friends }
}

const until = async (check: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 50))
  }
}

describe('friend network', () => {
  const cleanup: (() => Promise<void>)[] = []
  afterEach(async () => {
    const list = cleanup.splice(0)
    while (list.length) await list.pop()!()
  })

  const setup = async () => {
    const testnet = await createTestnet(3)
    cleanup.push(() => testnet.destroy())
    return testnet.bootstrap
  }
  const started = async (p: ReturnType<typeof peer>) => {
    await p.net.start()
    cleanup.push(() => p.net.stop())
    return p
  }

  it('connects two friends through the DHT and passes messages', { timeout: 30_000 }, async () => {
    const bootstrap = await setup()
    const a = peer('Anna', new Set(), bootstrap)
    const b = peer('Boris', new Set(), bootstrap)
    a.friends.add(b.net.peerId)
    b.friends.add(a.net.peerId)
    await started(a)
    await started(b)
    await until(() => a.net.isOnline(b.net.peerId) && b.net.isOnline(a.net.peerId))
    expect(a.log.online).toEqual([b.net.peerId])
    expect(b.log.online).toEqual([a.net.peerId])

    a.net.send(b.net.peerId, { t: 'presence', playing: { id: 'dev.example.game', title: 'Game' } })
    await until(() => b.log.messages.length > 0)
    expect(b.log.messages[0]).toEqual([a.net.peerId, { t: 'presence', playing: { id: 'dev.example.game', title: 'Game' } }])

    await a.net.stop()
    await until(() => b.log.offline.includes(a.net.peerId))
  })

  it('turns a connection from someone who is not a friend into a request', { timeout: 30_000 }, async () => {
    const bootstrap = await setup()
    const a = await started(peer('Anna', new Set(), bootstrap))
    const b = peer('Boris', new Set([a.net.peerId]), bootstrap)
    await started(b)
    await until(() => a.log.requests.length > 0 && b.log.awaiting.length > 0)
    expect(a.log.requests).toContain(b.net.peerId)
    expect(b.log.awaiting).toContainEqual([a.net.peerId, true])
    expect(a.net.isOnline(b.net.peerId)).toBe(false)

    // Accepting: Anna adds Boris and dials him.
    a.friends.add(b.net.peerId)
    a.net.dial(b.net.peerId, true)
    await until(() => a.net.isOnline(b.net.peerId) && b.net.isOnline(a.net.peerId))
    expect(b.log.online).toEqual([a.net.peerId])
  })

  it('connects over the local network when the address is known', { timeout: 30_000 }, async () => {
    // Bootstrap nodes that do not exist: only the LAN path can work.
    const bootstrap = [{ host: '127.0.0.1', port: 1 }]
    const a = peer('Anna', new Set(), bootstrap, true)
    const b = peer('Boris', new Set(), bootstrap, true)
    a.friends.add(b.net.peerId)
    b.friends.add(a.net.peerId)
    await started(a)
    await started(b)
    a.net.seenOnLan(b.net.peerId, '127.0.0.1', b.net.lanPort()!)
    a.net.dial(b.net.peerId, true)
    await until(() => a.net.isOnline(b.net.peerId) && b.net.isOnline(a.net.peerId))
    expect(a.log.online).toEqual([b.net.peerId])
  })

  it('reads its own mDNS records back', () => {
    const id = 'y'.repeat(52)
    const [ptr, ...rest] = serviceRecords(id, 4242, ['192.168.1.20'])
    expect(peersInResponse({ answers: [ptr], additionals: rest }, { address: '10.0.0.1' })).toEqual([{ peerId: id, host: '192.168.1.20', port: 4242 }])
    expect(peersInResponse({ answers: [ptr], additionals: rest.filter((r) => r.type !== 'A') }, { address: '10.0.0.1' })).toEqual([{ peerId: id, host: '10.0.0.1', port: 4242 }])
  })
})
