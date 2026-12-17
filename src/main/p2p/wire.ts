import type { Duplex } from 'node:stream'
import type { GameId, LibraryShare } from '../../shared/types'

/**
 * Messages between two launchers over an encrypted connection (docs/friends.md, "Protocol"):
 * one JSON object per line. Unknown types are ignored, so newer launchers can add messages.
 */
export type WireMessage =
  /** First message on every connection. `friend`: the sender has the receiver in their friend list. */
  | { t: 'hello'; v: 1; name: string; friend: boolean }
  /** What the sender plays now (null: nothing, or they do not show it). */
  | { t: 'presence'; playing: { id: GameId; title: string } | null }
  /** The sender's name changed. */
  | { t: 'name'; name: string }
  /** Asks for the sender's library. */
  | { t: 'library-request' }
  /** The sender's library, signed; `null` when they do not share it. */
  | { t: 'library'; share: LibraryShare | null }

/** Longest line accepted: a library of a few thousand games. */
export const MAX_LINE = 4 * 1024 * 1024

/** Sends and receives WireMessages on a stream. Closes the stream on a line that is too long or not JSON. */
export class Wire {
  private buffer = ''

  constructor(
    readonly stream: Duplex,
    onMessage: (m: WireMessage) => void
  ) {
    stream.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8')
      let nl: number
      while ((nl = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, nl)
        this.buffer = this.buffer.slice(nl + 1)
        if (!line.trim()) continue
        let msg: unknown
        try {
          msg = JSON.parse(line)
        } catch {
          stream.destroy()
          return
        }
        if (msg && typeof msg === 'object' && typeof (msg as { t?: unknown }).t === 'string') onMessage(msg as WireMessage)
      }
      if (this.buffer.length > MAX_LINE) stream.destroy()
    })
  }

  send(m: WireMessage) {
    if (!this.stream.destroyed) this.stream.write(JSON.stringify(m) + '\n')
  }

  close() {
    this.stream.end()
    setTimeout(() => this.stream.destroy(), 2000).unref?.()
  }
}
