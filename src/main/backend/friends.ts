import { isPeerId, parseShare, peerColor, SHARE_LINK_PREFIX } from '../../shared/share'
import type { Friend, LibraryShare } from '../../shared/types'
import { safeSegment, type Storage } from './storage'

/**
 * The friend list (docs/friends.md): peers/friends.json, plus the last library each friend
 * shared in peers/libraries/<peerId>.json. A friend is a peer id this launcher trusts;
 * connections (stage 3) are allowed only between friends.
 */

export const INVITE_PREFIX = 'launchplay://friend/'

interface StoredFriend {
  peerId: string
  /** The name the friend gives themselves (from their invite, share or connection). */
  displayName: string
  /** A name the user gave the friend here; shown instead of displayName. */
  alias?: string
  addedAt: string
  lastSeenAt?: string
}

/** launchplay://friend/<peerId>?name=<name>: what a friend needs to add this launcher. */
export function inviteLink(peerId: string, name: string): string {
  return `${INVITE_PREFIX}${peerId}?name=${encodeURIComponent(name)}`
}

/** Reads an invite link, or a bare peer id. */
export function parseInvite(input: string): { peerId: string; name?: string } {
  const s = input.trim()
  if (isPeerId(s.toLowerCase())) return { peerId: s.toLowerCase() }
  if (s.startsWith(SHARE_LINK_PREFIX)) throw new Error('This is a library link: open it with Open a friend’s library')
  if (s.startsWith(INVITE_PREFIX)) {
    const rest = s.slice(INVITE_PREFIX.length)
    const [id, query = ''] = rest.split('?')
    const peerId = id.replace(/\/+$/, '').toLowerCase()
    if (isPeerId(peerId)) {
      const name = new URLSearchParams(query).get('name')?.trim().slice(0, 64)
      return { peerId, ...(name ? { name } : {}) }
    }
  }
  throw new Error('Paste the invite link your friend sent, or their id')
}

export class FriendList {
  private friends: StoredFriend[] = []

  constructor(private readonly storage: Storage) {}

  private get file() {
    return this.storage.path('peers', 'friends.json')
  }

  private libraryFile(peerId: string) {
    return this.storage.path('peers', 'libraries', `${safeSegment(peerId)}.json`)
  }

  async load() {
    const data = await this.storage.readJson<{ friends?: StoredFriend[] }>(this.file).catch(() => null)
    this.friends = (data?.friends ?? []).filter((f) => isPeerId(f.peerId))
  }

  private async save() {
    await this.storage.writeJson(this.file, { friends: this.friends })
  }

  ids(): string[] {
    return this.friends.map((f) => f.peerId)
  }

  has(peerId: string) {
    return this.friends.some((f) => f.peerId === peerId)
  }

  /** Friends as the UI shows them; `online` and `nowPlaying` come from the connections (stage 3). */
  async list(): Promise<Friend[]> {
    return Promise.all(this.friends.map((f) => this.view(f)))
  }

  async get(peerId: string): Promise<Friend | null> {
    const f = this.friends.find((x) => x.peerId === peerId)
    return f ? this.view(f) : null
  }

  private async view(f: StoredFriend): Promise<Friend> {
    const lib = await this.library(f.peerId)
    return {
      peerId: f.peerId,
      displayName: f.alias || f.displayName,
      ...(f.alias ? { ownName: f.displayName } : {}),
      avatarColor: peerColor(f.peerId),
      addedAt: f.addedAt,
      online: false,
      ...(f.lastSeenAt ? { lastSeenAt: f.lastSeenAt } : {}),
      ...(lib ? { libraryAt: lib.createdAt, libraryGames: lib.games.length } : {})
    }
  }

  async add(peerId: string, name: string, self: string): Promise<void> {
    if (peerId === self) throw new Error('This is your own id')
    if (this.has(peerId)) return
    this.friends.push({ peerId, displayName: name.trim().slice(0, 64) || peerId.slice(0, 4), addedAt: new Date().toISOString() })
    await this.save()
  }

  async remove(peerId: string) {
    this.friends = this.friends.filter((f) => f.peerId !== peerId)
    await this.save()
    await this.storage.remove(this.libraryFile(peerId))
  }

  async rename(peerId: string, alias: string | null) {
    const f = this.friends.find((x) => x.peerId === peerId)
    if (!f) throw new Error('Not in your friends')
    const a = alias?.trim().slice(0, 64)
    if (a && a !== f.displayName) f.alias = a
    else delete f.alias
    await this.save()
  }

  /** Remembers a friend's name as they call themselves and when they were last heard from. */
  async seen(peerId: string, name?: string, at = new Date().toISOString()) {
    const f = this.friends.find((x) => x.peerId === peerId)
    if (!f) return
    if (name?.trim()) f.displayName = name.trim().slice(0, 64)
    f.lastSeenAt = at
    await this.save()
  }

  /** Keeps a friend's library when it is newer than the one kept. Only verified shares come here. */
  async saveLibrary(share: LibraryShare): Promise<boolean> {
    if (!this.has(share.from.peerId)) return false
    const old = await this.library(share.from.peerId)
    if (old && old.createdAt > share.createdAt) return false
    await this.storage.writeJson(this.libraryFile(share.from.peerId), share)
    await this.seen(share.from.peerId, share.from.displayName, share.createdAt)
    return true
  }

  /** Drops a friend's kept library. True when there was one. */
  async forgetLibrary(peerId: string): Promise<boolean> {
    if (!(await this.storage.exists(this.libraryFile(peerId)))) return false
    await this.storage.remove(this.libraryFile(peerId))
    return true
  }

  async library(peerId: string): Promise<LibraryShare | null> {
    const data = await this.storage.readJson<unknown>(this.libraryFile(peerId)).catch(() => null)
    if (!data) return null
    try {
      return parseShare(data)
    } catch {
      return null
    }
  }
}
