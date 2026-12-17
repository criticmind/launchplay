import { createPrivateKey, createPublicKey, generateKeyPairSync, sign as edSign, verify as edVerify, type KeyObject } from 'node:crypto'
import { signedPayload, z32decode, z32encode } from '../../shared/share'
import type { LibraryShare } from '../../shared/types'
import type { Storage } from './storage'

/**
 * This launcher's key pair (docs/friends.md). The peer id is the ed25519 public key; the
 * private key never leaves peers/identity.json. Where the OS offers a keychain (Electron
 * safeStorage), the private key is stored encrypted with it.
 */

/** Encrypts the private key with the OS keychain (Electron safeStorage). */
export interface SecretBox {
  available(): boolean
  encrypt(plain: string): Buffer
  decrypt(data: Buffer): string
}

interface StoredIdentity {
  version: 1
  peerId: string
  /** The 32-byte ed25519 seed, base64; encrypted with the keychain when `protected`. */
  secret: string
  protected: boolean
  createdAt: string
}

// DER headers of an ed25519 private key (PKCS#8) and public key (SPKI) around the raw 32 bytes.
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex')
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

export interface Identity {
  peerId: string
  /** The 32-byte seed: the same key pair for the direct connections (HyperDHT.keyPair(seed)). */
  seed: Buffer
  privateKey: KeyObject
}

function fromSeed(seed: Buffer): Identity {
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: 'der', type: 'pkcs8' })
  const raw = Buffer.from(createPublicKey(privateKey).export({ format: 'jwk' }).x!, 'base64url')
  return { peerId: z32encode(raw), seed, privateKey }
}

export class Peers {
  private loading?: Promise<Identity>

  constructor(
    private readonly storage: Storage,
    private readonly box?: SecretBox
  ) {}

  get file() {
    return this.storage.path('peers', 'identity.json')
  }

  /** The identity, made on first use. */
  identity(): Promise<Identity> {
    this.loading ??= this.load().catch((e) => {
      this.loading = undefined
      throw e
    })
    return this.loading
  }

  private async load(): Promise<Identity> {
    const stored = await this.storage.readJson<StoredIdentity>(this.file)
    if (stored) {
      let seed: Buffer
      try {
        seed = stored.protected ? Buffer.from(this.box!.decrypt(Buffer.from(stored.secret, 'base64')), 'base64') : Buffer.from(stored.secret, 'base64')
      } catch (e) {
        throw new Error('Could not read this launcher’s key from the system keychain', { cause: e })
      }
      const id = fromSeed(seed)
      if (id.peerId !== stored.peerId) throw new Error('The launcher’s key file is damaged (peers/identity.json)')
      return id
    }
    const seed = Buffer.from(generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' }).d!, 'base64url')
    const id = fromSeed(seed)
    const safe = !!this.box?.available()
    const secret = safe ? this.box!.encrypt(seed.toString('base64')).toString('base64') : seed.toString('base64')
    await this.storage.writeJson(this.file, { version: 1, peerId: id.peerId, secret, protected: safe, createdAt: new Date().toISOString() } satisfies StoredIdentity)
    return id
  }

  /** Signs a share with this launcher's key. */
  async sign(share: LibraryShare): Promise<LibraryShare> {
    const { privateKey } = await this.identity()
    const signature = edSign(null, Buffer.from(signedPayload(share)), privateKey).toString('base64url')
    return { ...share, signature }
  }
}

/** Whether the share was signed by the key its `from.peerId` names. */
export function verifyShare(share: LibraryShare): boolean {
  if (!share.signature) return false
  try {
    const raw = Buffer.from(z32decode(share.from.peerId))
    if (raw.length !== 32) return false
    const key = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' })
    return edVerify(null, Buffer.from(signedPayload(share)), key, Buffer.from(share.signature, 'base64url'))
  } catch {
    return false
  }
}
