import makeMdns from 'multicast-dns'
import type { RemoteInfo } from 'node:dgram'
import { networkInterfaces } from 'node:os'

/**
 * Finding friends on the local network with mDNS (docs/friends.md, "Local network").
 * Each launcher answers `_launchplay._tcp.local` with its peer id (TXT id=…) and the port of
 * its local server (SRV). Only the id is public: the connection itself is encrypted and
 * checked against the friend list like one over the internet.
 */

export const SERVICE = '_launchplay._tcp.local'

type Answer = { name: string; type: string; data?: unknown }
type Packet = { answers?: Answer[]; additionals?: Answer[]; questions?: { name: string; type: string }[] }

/** The records this launcher answers with. */
export function serviceRecords(peerId: string, port: number, addresses: string[]): Answer[] {
  const instance = `${peerId.slice(0, 16)}.${SERVICE}`
  const host = `lp-${peerId.slice(0, 16)}.local`
  return [
    { name: SERVICE, type: 'PTR', data: instance },
    { name: instance, type: 'SRV', data: { port, target: host } },
    { name: instance, type: 'TXT', data: [`id=${peerId}`] },
    ...addresses.map((a) => ({ name: host, type: 'A', data: a }))
  ]
}

/** Launchers announced in an mDNS response: id, address and port. */
export function peersInResponse(packet: Packet, from: Pick<RemoteInfo, 'address'>): { peerId: string; host: string; port: number }[] {
  const records = [...(packet.answers ?? []), ...(packet.additionals ?? [])]
  const out: { peerId: string; host: string; port: number }[] = []
  for (const txt of records.filter((r) => r.type === 'TXT' && r.name.endsWith(SERVICE))) {
    const entries = (Array.isArray(txt.data) ? txt.data : [txt.data]).map((d) => String(d))
    const peerId = entries.map((e) => e.match(/^id=(.+)$/)?.[1]).find(Boolean)
    const srv = records.find((r) => r.type === 'SRV' && r.name === txt.name)?.data as { port?: number; target?: string } | undefined
    if (!peerId || !srv?.port) continue
    const a = records.find((r) => r.type === 'A' && r.name === srv.target)?.data
    out.push({ peerId, host: typeof a === 'string' ? a : from.address, port: srv.port })
  }
  return out
}

function localAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address)
}

export class LanDiscovery {
  private mdns?: ReturnType<typeof makeMdns>
  private timer?: NodeJS.Timeout

  constructor(
    private readonly opts: {
      peerId: string
      port: number
      onPeer(peer: { peerId: string; host: string; port: number }): void
      /** How often to ask who is around, in ms. */
      intervalMs?: number
    }
  ) {}

  start() {
    const mdns = makeMdns()
    this.mdns = mdns
    mdns.on('error', () => {})
    mdns.on('query', (q: Packet) => {
      if (q.questions?.some((x) => x.name === SERVICE && (x.type === 'PTR' || x.type === 'ANY'))) {
        const [ptr, ...rest] = serviceRecords(this.opts.peerId, this.opts.port, localAddresses())
        mdns.respond({ answers: [ptr], additionals: rest } as never)
      }
    })
    mdns.on('response', (r: Packet, rinfo: RemoteInfo) => {
      for (const p of peersInResponse(r, rinfo)) if (p.peerId !== this.opts.peerId) this.opts.onPeer(p)
    })
    this.query()
    this.timer = setInterval(() => this.query(), this.opts.intervalMs ?? 30_000)
    this.timer.unref?.()
  }

  query() {
    this.mdns?.query({ questions: [{ name: SERVICE, type: 'PTR' }] } as never)
  }

  stop() {
    clearInterval(this.timer)
    this.mdns?.destroy()
    this.mdns = undefined
  }
}
