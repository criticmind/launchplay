# Friends

Friends share their libraries with each other without a server of ours. What travels between launchers is only **links**: to catalogs and to games in catalogs or at their own addresses. Game files and save files are never sent; a friend's game downloads from its own source, exactly as if it were added from a catalog or by link.

Status: sharing a library as a link or a file and the friend list work. Direct connections between friends (Hyperswarm / HyperDHT, plus mDNS on the local network) are the next stage.

## Identity

Each launcher has an ed25519 key pair, made the first time it is needed and kept in `peers/identity.json` in the data folder. The **peer id** is the public key in [z-base-32](https://philzimmermann.com/docs/human-oriented-base-32-encoding.txt) (52 characters, the encoding the Hyperswarm tools use), shown as `k7f3…q2ma` in the UI. The same 32-byte seed will be the key pair of the direct connections, so a friend is addressed by their peer id alone.

Where the OS has a keychain, the private key is stored encrypted with it (Electron `safeStorage`: Keychain on macOS, DPAPI on Windows, the Secret Service or KWallet on Linux). On Linux without a keyring it is stored as is, and the file says so (`"protected": false`). If the key cannot be decrypted (the keychain was reset), the launcher refuses to make a new one silently, since that would change its id for every friend.

The name shown to friends is **Settings → Friends → Name shown to friends**, or the OS user name when it is empty. The avatar color is picked from the peer id, so a friend looks the same on every machine.

## Friend list

A friend is a peer id this launcher trusts. **Friends → Copy invite link** gives

```
launchplay://friend/<peerId>?name=<name>
```

and **Add friend** takes such a link or a bare id (the name is then asked for). A library share opened from someone who is not a friend yet has **Add to friends**. Direct connections (next stage) are made only between two launchers that have added each other.

The list is `peers/friends.json`: peer id, the name the friend gives themselves (updated from their shares and, later, connections), an optional name given here (**Rename…**; only this user sees it), when they were added and last heard from. The last library each friend shared, once its signature checks out, is kept in `peers/libraries/<peerId>.json` and opens with **Library** on the friend's row; an older share never replaces a newer one. Removing a friend removes that file too; games added from it stay in the library.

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
- `src/main/backend/disk.ts`: `getIdentity`, `createShare`, `openShare`; `saveShareFile` is the native save dialog in `src/main/index.ts`.
- `src/renderer/src/components/SharedLibrary.tsx`: share dialog, open dialog, friend's library view.
