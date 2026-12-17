// Minimal typings for the Holepunch modules used by the friend network (they ship none).

declare module 'hyperdht' {
  import type { Duplex } from 'node:stream'
  export interface KeyPair {
    publicKey: Buffer
    secretKey: Buffer
  }
  /** An encrypted connection (a @hyperswarm/secret-stream). */
  export interface EncryptedSocket extends Duplex {
    remotePublicKey: Buffer
    isInitiator: boolean
    setKeepAlive?(ms: number): void
    setTimeout?(ms: number): void
  }
  export interface Server {
    listen(keyPair: KeyPair): Promise<void>
    close(): Promise<void>
    on(event: 'connection', listener: (socket: EncryptedSocket) => void): this
  }
  export interface DHTOptions {
    bootstrap?: { host: string; port: number }[] | string[]
    host?: string
    port?: number
    ephemeral?: boolean
  }
  export default class DHT {
    constructor(opts?: DHTOptions)
    static keyPair(seed?: Buffer): KeyPair
    createServer(opts: { firewall?(remotePublicKey: Buffer): boolean }, onconnection?: (socket: EncryptedSocket) => void): Server
    connect(publicKey: Buffer, opts?: { keyPair?: KeyPair }): EncryptedSocket
    fullyBootstrapped(): Promise<void>
    destroy(): Promise<void>
  }
}

declare module 'hyperdht/testnet' {
  import type DHT from 'hyperdht'
  export default function createTestnet(size?: number): Promise<{ bootstrap: { host: string; port: number }[]; createNode(): DHT; destroy(): Promise<void> }>
}

declare module '@hyperswarm/secret-stream' {
  import type { Duplex } from 'node:stream'
  import type { EncryptedSocket, KeyPair } from 'hyperdht'
  export default class SecretStream extends Duplex implements EncryptedSocket {
    constructor(isInitiator: boolean, rawStream: Duplex, opts?: { keyPair?: KeyPair; remotePublicKey?: Buffer })
    remotePublicKey: Buffer
    isInitiator: boolean
    setKeepAlive(ms: number): void
    setTimeout(ms: number): void
  }
}
