import type { GameLink, LibraryShare } from './types'

/**
 * Library shares between friends (docs/friends.md): a signed list of links to catalogs and
 * games, never game files or saves. The same document travels as a link
 * (launchplay://share/…), as a .lpshare file, and later over a direct connection.
 */

export const SHARE_SCHEMA = 'launchplay.share/v1'
export const SHARE_LINK_PREFIX = 'launchplay://share/'
export const SHARE_FILE_EXT = 'lpshare'

/* ───────────── Peer ids ───────────── */

/** z-base-32, the human-friendly base32 used for keys by the Hyperswarm tools. */
const Z32 = 'ybndrfg8ejkmcpqxot1uwisza345h769'

export function z32encode(bytes: Uint8Array): string {
  let out = ''
  let bits = 0
  let value = 0
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += Z32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += Z32[(value << (5 - bits)) & 31]
  return out
}

export function z32decode(s: string): Uint8Array {
  const out: number[] = []
  let bits = 0
  let value = 0
  for (const ch of s.toLowerCase()) {
    const i = Z32.indexOf(ch)
    if (i < 0) throw new Error(`Not a peer id: ${s}`)
    value = ((value << 5) | i) & 0xffff
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Uint8Array.from(out)
}

/** A peer id is the z-base-32 form of a 32-byte ed25519 public key: 52 characters. */
export function isPeerId(s: unknown): s is string {
  return typeof s === 'string' && /^[ybndrfg8ejkmcpqxot1uwisza345h769]{52}$/.test(s)
}

/** "k7f3…q2ma": a peer id short enough for the UI. */
export function shortPeerId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id
}

/** Avatar color picked from the peer id, so a friend looks the same on every machine. */
export function peerColor(id: string): string {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `hsl(${h % 360} 62% 52%)`
}

/* ───────────── Document ───────────── */

/** JSON with object keys sorted at every level: the bytes that are signed. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(',')}}`
  return JSON.stringify(value)
}

/** What the signature covers: the whole share except the signature itself. */
export function signedPayload(share: LibraryShare): string {
  const { signature: _sig, ...rest } = share
  return canonicalJson(rest)
}

/**
 * A link that is safe to give to someone else: no user name or password, and no access token
 * in the query (a private GitHub repository is read with ?token=…).
 */
export function publicUrl(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    // owner/repo[@ref] and github:… references are not URLs and hold no secrets.
    return /^(github:)?[\w.-]+\/[\w./@-]+$/i.test(url) ? url : null
  }
  if (!/^(https?|github):$/.test(u.protocol)) return null
  u.username = ''
  u.password = ''
  for (const key of Array.from(u.searchParams.keys())) if (/token|key|secret|password|sig|auth/i.test(key)) u.searchParams.delete(key)
  return u.toString()
}

export function publicLink(link: GameLink): GameLink | null {
  const url = publicUrl(link.url)
  return url ? { url, ...(link.gameId ? { gameId: link.gameId } : {}) } : null
}

/** Checks the shape of a share read from a link, file or friend. Throws with a readable reason. */
export function parseShare(data: unknown): LibraryShare {
  const s = data as Partial<LibraryShare> | null
  if (!s || typeof s !== 'object' || s.schema !== SHARE_SCHEMA) throw new Error('This is not a LaunchPlay library share')
  if (!s.from || !isPeerId(s.from.peerId) || typeof s.from.displayName !== 'string') throw new Error('The share does not say who made it')
  const games = Array.isArray(s.games) ? s.games : []
  const catalogs = Array.isArray(s.catalogs) ? s.catalogs : []
  return {
    schema: SHARE_SCHEMA,
    from: { peerId: s.from.peerId, displayName: s.from.displayName.slice(0, 64) },
    createdAt: String(s.createdAt ?? ''),
    catalogs: catalogs.filter((c) => c && typeof c.url === 'string' && publicUrl(c.url)).map((c) => ({ ...c, name: String(c.name || c.url) })),
    games: games.filter((g) => g && g.link && typeof g.link.url === 'string' && publicUrl(g.link.url) && typeof g.title === 'string'),
    ...(typeof s.signature === 'string' ? { signature: s.signature } : {})
  }
}

/* ───────────── Link and text forms ───────────── */

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

/** launchplay://share/<deflated JSON, base64url>. */
export async function encodeShareLink(share: LibraryShare): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(share)), new CompressionStream('deflate-raw'))
  return SHARE_LINK_PREFIX + toBase64Url(packed)
}

/** Whether pasted text is a share (its link or its JSON), rather than a game or catalog link. */
export function isShareText(text: string): boolean {
  const s = text.trim()
  return s.startsWith(SHARE_LINK_PREFIX) || (s.startsWith('{') && s.includes(SHARE_SCHEMA))
}

/** Whether a path or file name is a share file. */
export function isShareFile(path: string): boolean {
  return new RegExp(`\\.${SHARE_FILE_EXT}$`, 'i').test(path.trim())
}

/** Reads a share from its link or its JSON text. Does not check the signature. */
export async function decodeShareText(text: string): Promise<LibraryShare> {
  const s = text.trim()
  let json: string
  if (s.startsWith(SHARE_LINK_PREFIX)) {
    try {
      json = new TextDecoder().decode(await pipe(fromBase64Url(s.slice(SHARE_LINK_PREFIX.length).replace(/[\s/]+$/, '')), new DecompressionStream('deflate-raw')))
    } catch {
      throw new Error('The share link is damaged: copy it again')
    }
  } else json = s
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw new Error('This is not a LaunchPlay library share')
  }
  return parseShare(data)
}
