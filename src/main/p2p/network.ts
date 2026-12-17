import SecretStream from '@hyperswarm/secret-stream'
import DHT, { type DHTOptions, type EncryptedSocket, type KeyPair, type Server } from 'hyperdht'
import { createServer, connect as tcpConnect, type Server as TcpServer } from 'node:net'
import { z32decode, z32encode } from '../../shared/share'
import { LanDiscovery } from './lan'
import { Wire, type WireMessage } from './wire'

/**
 * Direct, encrypted connections between friends (docs/friends.md, "Connections").
 *
 * - Internet: HyperDHT. Each launcher listens on its own key pair (the same ed25519 key as its
 *   peer id) and finds friends by their public key; the DHT punches through NATs. No server of
 *   ours: only the public HyperDHT bootstrap nodes.
 * - Local network: mDNS announces the peer id and a TCP port; the TCP connection is encrypted
 *   and authenticated with the same Noise handshake (@hyperswarm/secret-stream).
 *
 * Either way the remote key is checked: a session starts only between two launchers that have
 * each other in their friend lists. A launcher that has us but we do not have it becomes a
 * friend request; a friend that does not have us yet is "awaiting".
 */

export interface NetworkHooks {
  /** The name sent to friends. */
  name(): string
  isFriend(peerId: string): boolean
  friends(): string[]
  onOnline(peerId: string, name: string): void
  onOffline(peerId: string): void
  /** Someone who added us connected, but they are not in our list. */
  onRequest(peerId: string, name: string): void
  /** A friend connected or answered, and has (false) or has not (true) added us. */
  onAwaiting(peerId: string, awaiting: boolean): void
  onMessage(peerId: string, msg: WireMessage): void
}

export interface NetworkOptions {
  /** The 32-byte seed of this launcher's key (peers/identity.json). */
  seed: Buffer
  hooks: NetworkHooks
  /** Find friends on the local network with mDNS. */
  lan: boolean
  /** HyperDHT options; tests use a local testnet. */
  dht?: DHTOptions
  /** How often friends who are not connected are tried again, at most; default 30 s. */
  dialIntervalMs?: number
  lanIntervalMs?: number
}

interface Session {
  wire: Wire
  /** Who opened the connection: decides which one stays when two open at once. */
  initiator: string
}

const HELLO_TIMEOUT = 15_000
const MAX_BACKOFF = 5 * 60_000

export class FriendNetwork {
  readonly peerId: string
  readonly lan: boolean
  private readonly keyPair: KeyPair
  private dht?: DHT
  private server?: Server
  private tcp?: TcpServer
  private discovery?: LanDiscovery
  private timer?: NodeJS.Timeout
  private stopped = false
  private readonly sessions = new Map<string, Session>()
  private readonly dialing = new Set<string>()
  private readonly retry = new Map<string, { at: number; delay: number }>()
  private readonly lanPeers = new Map<string, { host: string; port: number }>()
  private readonly sockets = new Set<EncryptedSocket>()

  constructor(private readonly opts: NetworkOptions) {
    this.keyPair = DHT.keyPair(opts.seed)
    this.peerId = z32encode(this.keyPair.publicKey)
    this.lan = opts.lan
  }

  async start() {
    this.dht = new DHT(this.opts.dht)
    if (this.stopped) return
    // Everyone may connect: a launcher that is not a friend can only leave a friend request.
    this.server = this.dht.createServer({}, (socket) => this.attach(socket))
    // The local network works without the internet: it starts first.
    if (this.opts.lan) await this.startLan()
    if (this.stopped) return
    await this.server.listen(this.keyPair)
    const tick = this.opts.dialIntervalMs ?? 30_000
    this.timer = setInterval(() => this.dialAll(), Math.min(tick, 30_000))
    this.timer.unref?.()
    this.dialAll()
  }

  private async startLan() {
    const tcp = createServer((raw) => {
      raw.on('error', () => {})
      const s = new SecretStream(false, raw, { keyPair: this.keyPair })
      s.on('error', () => {})
      s.once('connect', () => this.attach(s))
    })
    this.tcp = tcp
    await new Promise<void>((resolve, reject) => {
      tcp.once('error', reject)
      tcp.listen(0, () => resolve())
    })
    const port = (tcp.address() as { port: number }).port
    this.discovery = new LanDiscovery({
      peerId: this.peerId,
      port,
      intervalMs: this.opts.lanIntervalMs,
      onPeer: (p) => {
        this.lanPeers.set(p.peerId, { host: p.host, port: p.port })
        if (this.opts.hooks.isFriend(p.peerId) && !this.sessions.has(p.peerId)) this.dial(p.peerId, true)
      }
    })
    this.discovery.start()
  }

  async stop() {
    this.stopped = true
    clearInterval(this.timer)
    this.discovery?.stop()
    for (const s of this.sockets) s.destroy()
    this.tcp?.close()
    await this.server?.close().catch(() => {})
    await this.dht?.destroy().catch(() => {})
  }

  isOnline(peerId: string) {
    return this.sessions.has(peerId)
  }

  online(): string[] {
    return [...this.sessions.keys()]
  }

  send(peerId: string, msg: WireMessage) {
    this.sessions.get(peerId)?.wire.send(msg)
  }

  broadcast(msg: WireMessage) {
    for (const s of this.sessions.values()) s.wire.send(msg)
  }

  /** Ends the connection with a peer (e.g. removed from friends). */
  disconnect(peerId: string) {
    const s = this.sessions.get(peerId)
    if (!s) return
    this.sessions.delete(peerId)
    s.wire.close()
    this.opts.hooks.onOffline(peerId)
  }

  /** Tries every friend who is not connected and whose next attempt is due. */
  private dialAll() {
    const now = Date.now()
    for (const id of this.opts.hooks.friends()) if (!this.sessions.has(id) && (this.retry.get(id)?.at ?? 0) <= now) this.dial(id)
  }

  /** Connects to a peer now: over the local network when it was seen there, else through the DHT. */
  dial(peerId: string, force = false) {
    if (this.stopped || this.dialing.has(peerId) || this.sessions.has(peerId)) return
    if (force) this.retry.delete(peerId)
    this.dialing.add(peerId)
    const remotePublicKey = Buffer.from(z32decode(peerId))
    const lanPeer = this.lanPeers.get(peerId)
    let socket: EncryptedSocket
    if (lanPeer) {
      const raw = tcpConnect(lanPeer.port, lanPeer.host)
      raw.on('error', () => {})
      socket = new SecretStream(true, raw, { keyPair: this.keyPair, remotePublicKey })
    } else if (this.dht) {
      socket = this.dht.connect(remotePublicKey, { keyPair: this.keyPair })
    } else {
      this.dialing.delete(peerId)
      return
    }
    let opened = false
    const done = (ok: boolean) => {
      if (!this.dialing.delete(peerId)) return
      if (ok) return
      if (lanPeer) this.lanPeers.delete(peerId) // stale address: the DHT next time
      const delay = Math.min((this.retry.get(peerId)?.delay ?? 15_000) * 2, MAX_BACKOFF)
      this.retry.set(peerId, { at: Date.now() + delay, delay })
    }
    socket.on('error', () => {})
    socket.once(lanPeer ? 'connect' : 'open', () => {
      opened = true
      done(true)
      this.attach(socket)
    })
    socket.once('close', () => {
      if (!opened) done(false)
    })
  }

  /** A connection whose remote key is known: says hello, then becomes a session, a request, or nothing. */
  private attach(socket: EncryptedSocket) {
    if (this.stopped) {
      socket.destroy()
      return
    }
    this.sockets.add(socket)
    // Notice a friend who went away without closing (sleep, lost network).
    socket.setKeepAlive?.(10_000)
    socket.setTimeout?.(30_000)
    const remote = z32encode(socket.remotePublicKey)
    const hooks = this.opts.hooks
    let established = false
    const helloTimer = setTimeout(() => socket.destroy(), HELLO_TIMEOUT)
    helloTimer.unref?.()

    const wire = new Wire(socket, (msg) => {
      if (msg.t === 'hello') {
        clearTimeout(helloTimer)
        if (established) return
        const name = String(msg.name ?? '').slice(0, 64)
        if (!hooks.isFriend(remote)) {
          if (msg.friend) hooks.onRequest(remote, name)
          wire.close()
          return
        }
        hooks.onAwaiting(remote, !msg.friend)
        if (!msg.friend) {
          wire.close()
          return
        }
        const initiator = socket.isInitiator ? this.peerId : remote
        const existing = this.sessions.get(remote)
        if (existing) {
          // Both sides dialed at once: both keep the connection opened by the smaller peer id.
          // The same side dialing again means the old connection went stale: the new one wins.
          if (existing.initiator < initiator) {
            wire.close()
            return
          }
          this.sessions.delete(remote)
          existing.wire.close()
        }
        established = true
        this.sessions.set(remote, { wire, initiator })
        this.retry.delete(remote)
        if (!existing) hooks.onOnline(remote, name)
        return
      }
      if (established && this.sessions.get(remote)?.wire === wire) hooks.onMessage(remote, msg)
    })

    socket.on('error', () => {})
    socket.once('close', () => {
      clearTimeout(helloTimer)
      this.sockets.delete(socket)
      if (this.sessions.get(remote)?.wire === wire) {
        this.sessions.delete(remote)
        hooks.onOffline(remote)
      }
    })
    wire.send({ t: 'hello', v: 1, name: hooks.name(), friend: hooks.isFriend(remote) })
  }

  /** Test hook: connect over TCP to a launcher at a known address, as if mDNS had found it. */
  seenOnLan(peerId: string, host: string, port: number) {
    this.lanPeers.set(peerId, { host, port })
  }

  /** The TCP port of the local network server, when it runs. */
  lanPort(): number | undefined {
    return (this.tcp?.address() as { port: number } | null)?.port
  }
}
