import { createHash } from 'node:crypto'
import { rename } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { GameManifest } from '../../shared/types'
import { download, type Fetcher } from './net'
import type { Storage } from './storage'

/**
 * Media cache. Posters, hero art, logos, screenshots and video thumbnails are downloaded
 * into the data folder and served to the UI through the `lp-media:` protocol, so the
 * library looks complete offline. Videos stay remote (they are large; cached on demand later).
 */

export const MEDIA_SCHEME = 'lp-media'

/** `lp-media://local/<path relative to the data folder>` */
export function mediaUrl(storage: Storage, file: string): string {
  const rel = relative(storage.root, file).split(/[\\/]/).map(encodeURIComponent).join('/')
  return `${MEDIA_SCHEME}://local/${rel}`
}

/** Inverse of mediaUrl: absolute path in the data folder, or null for a foreign/invalid URL. */
export function mediaPath(storage: Storage, url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== `${MEDIA_SCHEME}:` || u.hostname !== 'local') return null
    return storage.path(...u.pathname.split('/').filter(Boolean).map(decodeURIComponent))
  } catch {
    return null
  }
}

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg'
}

function extFor(url: string, contentType: string | null): string {
  const type = contentType?.split(';')[0].trim().toLowerCase()
  if (type && EXT_BY_TYPE[type]) return EXT_BY_TYPE[type]
  const m = new URL(url).pathname.match(/\.(jpe?g|png|webp|gif|avif|svg)$/i)
  return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'img'
}

/** Downloads one image as `<dir>/<name>.<ext>`; returns its lp-media URL, or the remote URL on failure. */
export async function cacheImage(storage: Storage, fetcher: Fetcher, url: string, dir: string, name: string): Promise<string> {
  if (url.startsWith(`${MEDIA_SCHEME}:`) || url.startsWith('data:')) return url
  const tmp = join(dir, `${name}.download`)
  try {
    const type = await download(fetcher, url, tmp)
    const file = join(dir, `${name}.${extFor(url, type)}`)
    await rename(tmp, file)
    return mediaUrl(storage, file)
  } catch (e) {
    console.warn(`[media] ${url}: ${(e as Error).message}`)
    return url
  }
}

/**
 * Caches all images of a manifest into games/<id>/media/ and returns a copy whose
 * links point to the local files. Images that fail to download keep their remote URL.
 */
export async function cacheManifestMedia(storage: Storage, fetcher: Fetcher, manifest: GameManifest): Promise<GameManifest> {
  const dir = join(storage.gameDir(manifest.id), 'media')
  const m = manifest.media
  const [poster, hero, logo, screenshots, videos] = await Promise.all([
    cacheImage(storage, fetcher, m.poster, dir, 'poster'),
    cacheImage(storage, fetcher, m.hero, dir, 'hero'),
    m.logo ? cacheImage(storage, fetcher, m.logo, dir, 'logo') : undefined,
    Promise.all(m.screenshots.map((s, i) => cacheImage(storage, fetcher, s, join(dir, 'screenshots'), pad(i + 1)))),
    m.videos
      ? Promise.all(
          m.videos.map(async (v, i) =>
            v.thumbnail ? { ...v, thumbnail: await cacheImage(storage, fetcher, v.thumbnail, join(dir, 'videos'), `${pad(i + 1)}-thumb`) } : v
          )
        )
      : undefined
  ])
  return { ...manifest, media: { ...m, poster, hero, logo, screenshots, videos } }
}

/** Short stable file name for a URL (catalog poster thumbnails). */
export function urlKey(url: string): string {
  return createHash('sha1').update(url).digest('hex').slice(0, 16)
}

const pad = (n: number) => String(n).padStart(2, '0')
