import { net, protocol } from 'electron'
import { pathToFileURL } from 'node:url'
import { MEDIA_SCHEME, mediaPath } from './media'
import type { Storage } from './storage'

/** Must run before app `ready`. */
export function registerMediaScheme() {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
  ])
}

/** Serves cached media from the data folder: lp-media://local/games/<id>/media/poster.jpg */
export function handleMediaScheme(storage: Storage) {
  protocol.handle(MEDIA_SCHEME, (req) => {
    const file = mediaPath(storage, req.url)
    if (!file) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).href, { headers: req.headers })
  })
}
