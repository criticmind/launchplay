import { createHash } from 'node:crypto'
import type { GameManifest, GameText } from '../../shared/types'
import type { Fetcher } from './net'

/**
 * Descriptions kept in Markdown files next to a manifest (`descriptionFile`, also per locale).
 * They are read when the metadata is read, and their text goes into the manifest's
 * `description`, so the game page works offline. A file that cannot be read leaves the
 * manifest's own `description` in place.
 */

const TIMEOUT_MS = 30_000
/** Descriptions are text; anything larger is cut. */
export const MAX_DESCRIPTION_BYTES = 256 * 1024

export interface LoadedTexts {
  manifest: GameManifest
  /** sha256 of every file read, by URL: tells a refresh whether a description changed. */
  files: Record<string, string>
}

/** Reads every description file of `m` and puts their text in place. */
export async function loadDescriptions(fetcher: Fetcher, m: GameManifest): Promise<LoadedTexts> {
  const links = [m.descriptionFile, ...Object.values(m.locales ?? {}).map((t) => t.descriptionFile)].filter((u): u is string => !!u)
  if (!links.length) return { manifest: m, files: {} }
  const texts = new Map<string, string>()
  await Promise.all(
    [...new Set(links)].map(async (url) => {
      try {
        texts.set(url, await fetchText(fetcher, url))
      } catch (e) {
        console.warn(`[manifest ${m.id}] description ${url}: ${(e as Error).message}`)
      }
    })
  )
  const files = Object.fromEntries([...texts].map(([url, text]) => [url, createHash('sha256').update(text).digest('hex')]))
  const fill = <T extends GameText>(t: T): T => {
    const text = t.descriptionFile ? texts.get(t.descriptionFile) : undefined
    return text?.trim() ? { ...t, description: text } : t
  }
  const main = m.descriptionFile ? texts.get(m.descriptionFile) : undefined
  const manifest: GameManifest = main?.trim() ? { ...m, description: main } : { ...m }
  if (m.locales) manifest.locales = Object.fromEntries(Object.entries(m.locales).map(([k, t]) => [k, fill(t)]))
  return { manifest, files }
}

async function fetchText(fetcher: Fetcher, url: string): Promise<string> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText || 'error'}`)
  const buf = new Uint8Array(await res.arrayBuffer())
  const text = new TextDecoder('utf-8').decode(buf.subarray(0, MAX_DESCRIPTION_BYTES)).replace(/^\uFEFF/, '')
  return absoluteLinks(text, url)
}

/**
 * Relative links in the Markdown point next to the file: they are made absolute, so they still
 * work once the text is stored in the manifest. Links that are not http(s) are left as written
 * (the UI does not open them).
 */
export function absoluteLinks(md: string, base: string): string {
  return md.replace(/(!?\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (all, open: string, href: string, close: string) => {
    if (/^([a-z][a-z0-9+.-]*:|#)/i.test(href)) return all
    try {
      const abs = new URL(href, base)
      return abs.protocol === 'http:' || abs.protocol === 'https:' ? `${open}${abs.href}${close}` : all
    } catch {
      return all
    }
  })
}
