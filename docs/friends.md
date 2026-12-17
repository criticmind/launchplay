# Friends

Friends share their libraries with each other without a server of ours. What travels between launchers is only **links**: to catalogs and to games in catalogs or at their own addresses. Game files and save files are never sent; a friend's game downloads from its own source, exactly as if it were added from a catalog or by link.

Status: everything described here works: sharing a library as a link or a file, the friend list, direct connections with friend requests and online status, live library exchange and "now playing".

## Identity

Each launcher has an ed25519 key pair, made the first time it is needed and kept in `peers/identity.json` in the data folder. The **peer id** is the public key in [z-base-32](https://philzimmermann.com/docs/human-oriented-base-32-encoding.txt) (52 characters, the encoding the Hyperswarm tools use), shown as `k7f3…q2ma` in the UI. The same 32-byte seed will be the key pair of the direct connections, so a friend is addressed by their peer id alone.

Where the OS has a keychain, the private key is stored encrypted with it (Electron `safeStorage`: Keychain on macOS, DPAPI on Windows, the Secret Service or KWallet on Linux). On Linux without a keyring it is stored as is, and the file says so (`"protected": false`). If the key cannot be decrypted (the keychain was reset), the launcher refuses to make a new one silently, since that would change its id for every friend.

The name shown to friends is **Settings → Friends → Name shown to friends**, or the OS user name when it is empty. The avatar color is picked from the peer id, so a friend looks the same on every machine.

## Friend list

A friend is a peer id this launcher trusts. **Friends → Copy invite link** gives

```
launchplay://friend/<peerId>?name=<name>
```

and **Add friend** takes such a link or a bare id (the name is then asked for). A library share opened from someone who is not a friend yet has **Add to friends**. Direct connections are made only between two launchers that have added each other (see below).

The list is `peers/friends.json`: peer id, the name the friend gives themselves (updated from their shares and, later, connections), an optional name given here (**Rename…**; only this user sees it), when they were added and last heard from. The last library each friend shared, once its signature checks out, is kept in `peers/libraries/<peerId>.json` and opens with **Library** on the friend's row; an older share never replaces a newer one. Removing a friend removes that file too; games added from it stay in the library.

## Connections

`src/main/p2p/`. Two ways to reach a friend, both end-to-end encrypted with the Noise handshake of [`@hyperswarm/secret-stream`](https://github.com/holepunchto/hyperswarm-secret-stream) and both authenticated by the friend's key:

- **Internet: [HyperDHT](https://docs.pears.com/building-blocks/hyperdht)**. Each launcher listens on its own key pair (`DHT.keyPair(seed)`, the same ed25519 key as its peer id) and dials friends by their public key; the DHT punches holes through NATs. The only third-party machines are the public HyperDHT bootstrap nodes, which help peers find each other and see no content. Friends who are connected see each other's IP address. Two launchers that are both behind strict (symmetric) NATs may not connect; then sharing by link or file still works.
- **Local network: mDNS**. With **Find friends on the local network** on, a launcher answers `_launchplay._tcp.local` queries with its peer id (TXT `id=…`) and a TCP port (SRV), and asks every 30 seconds. A friend found this way is dialed over TCP first, then the DHT if that fails.

Friends who are not connected are dialed every 30 seconds at first, backing off to every 5 minutes while they stay unreachable; adding a friend or finding them on the local network dials at once. Keep-alives notice a friend who went away without closing (sleep, lost network) within about 30 seconds.

**Who connects.** Anyone may open a connection, but each side first sends `hello` with its name and whether it has the other in its friend list. A session starts only when both have each other. A launcher that has us but we do not have it becomes a **friend request** (Accept adds it; Decline ignores it until restart; at most 20 are kept, in memory only, since the other side keeps asking). A friend who answers without having us is shown as **Has not added you yet**.

**Protocol.** One JSON object per line, at most 4 MB per line; unknown message types are ignored so newer versions can add some:

| Message | Meaning |
| --- | --- |
| `{"t":"hello","v":1,"name":"Anna","friend":true}` | First message on every connection |
| `{"t":"presence","playing":{"id":"<gameId>","title":"…"}\|null}` | What the sender plays now; sent on connect and whenever it changes, `null` when nothing runs or the sender does not show it |
| `{"t":"library-request"}` | Asks for the receiver's library; each side sends it on connect |
| `{"t":"library","share":{…}\|null}` | The sender's library (a signed `launchplay.share/v1`), in answer to a request and again a few seconds after the library or the connected catalogs change; `null` when the sender does not show it, and the receiver then drops the kept copy |
| `{"t":"name","name":"…"}` | The sender changed their name |

A library that arrives this way is kept only if it is signed by the friend it came from and is newer than the kept one.

When both sides dial at once, both keep the connection opened by the smaller peer id; a new connection from the same side replaces a stale one.

**Settings → Friends**: **Show my library to friends** (on by default: connected friends get its links and updates), **Show friends what I am playing** (off by default), **Connect to friends directly** (on by default; off stops the DHT and mDNS entirely) and **Find friends on the local network** (on by default). `LAUNCHPLAY_P2P=0` turns the network off for a run; `LAUNCHPLAY_DHT_BOOTSTRAP=host:port,…` uses other bootstrap nodes (a private or test DHT, e.g. `hyperdht/testnet`).

## Links that open the app

`launchplay://share/…` and `launchplay://friend/…` open LaunchPlay like the `launchplay://open?url=…` links of [badges.md](badges.md): a share opens the friend's library, an invite opens **Add friend** filled in. Nothing is added until the user confirms. Both can also be pasted into **Add by link**.

## Library share (`launchplay.share/v1`)

```json
{
  "schema": "launchplay.share/v1",
  "from": { "peerId": "yyy…52 chars", "displayName": "Anna" },
  "createdAt": "2026-12-17T10:00:00.000Z",
  "catalogs": [{ "url": "https://example.com/catalog.json", "name": "Example games" }],
  "games": [
    {
      "link": { "url": "https://example.com/catalog.json", "gameId": "dev.example.starfall" },
      "title": "Starfall",
      "titles": { "ru": "Звездопад" },
      "poster": "https://example.com/starfall/poster.jpg",
      "genres": ["action"]
    }
  ],
  "signature": "base64url ed25519 signature"
}
```

- `catalogs`: connected catalogs with web addresses.
- `games`: library games that have a link: a game from a connected catalog is shared as the catalog's address and the game id; a game added by link keeps its link. Games added from disk, hidden games and anything from a file on this computer are left out (the share dialog says how many).
- `poster`: the web address of the cover from the game's metadata, when there is one; the receiver's preview reads the full metadata anyway.
- `signature`: ed25519 over the canonical JSON of everything else (object keys sorted at every level, no whitespace). The receiver checks it against `from.peerId` and shows **Signed by …** or **Signature does not match**. Either way every link is read and checked like any other catalog or game link, so a changed list can at worst point to other public links.

Before anything is shared, links lose their user name, password and any query parameter that looks like a secret (`token`, `access_token`, `key`, `secret`, `password`, `sig`, `auth`), so the token of a private GitHub repository never leaves the computer.

### Forms

- **Link**: `launchplay://share/<data>`, where `<data>` is the share's JSON, deflated (raw DEFLATE) and base64url-encoded. **Friends → Share library → Copy link**.
- **File**: the JSON itself, `<name>.lpshare`. **Friends → Share library → Save as file**.

Both open with **Friends → Open a friend's library**, the **Add by link** dialog (paste the link), or by dropping a `.lpshare` file onto the window. The friend's library shows their catalogs (preview, connect) and games (preview, add, install); nothing is added until the user picks it.

## Code

- `src/shared/share.ts`: peer id encoding, canonical JSON, link encoding, `publicUrl` (secret stripping), `parseShare`.
- `src/main/backend/peers.ts`: the key pair, signing and `verifyShare`.
- `src/main/backend/friends.ts`: the friend list, invites and kept libraries.
- `src/main/p2p/network.ts`: HyperDHT and local connections, hello, sessions; `lan.ts`: mDNS; `wire.ts`: messages.
- `src/main/backend/disk.ts`: `getIdentity`, `createShare`, `openShare`; `saveShareFile` is the native save dialog in `src/main/index.ts`.
- `src/renderer/src/components/SharedLibrary.tsx`: share dialog, open dialog, friend's library view.
