import { parse as parseToml } from 'smol-toml'
import { parse as parseYaml } from 'yaml'
import type { Fetcher } from './net'

/**
 * Catalogs and game metadata can be written in JSON, YAML or TOML. The format is taken
 * from the file extension; a link without one is read as JSON.
 */

const TIMEOUT_MS = 30_000

export type DocFormat = 'json' | 'yaml' | 'toml'

export function formatOf(url: string): DocFormat {
  let path = url
  try {
    path = new URL(url).pathname
  } catch {
    // keep the raw string
  }
  if (/\.ya?ml$/i.test(path)) return 'yaml'
  if (/\.toml$/i.test(path)) return 'toml'
  return 'json'
}

export function parseDocument(text: string, format: DocFormat, url: string): unknown {
  const body = text.replace(/^﻿/, '')
  try {
    if (format === 'yaml') return parseYaml(body, { maxAliasCount: 100 })
    if (format === 'toml') return parseToml(body)
    return JSON.parse(body)
  } catch (e) {
    throw new Error(`Not a valid ${format.toUpperCase()} document: ${url} (${(e as Error).message.split('\n')[0]})`, { cause: e })
  }
}

export class NotFoundError extends Error {}

export interface FetchedDocument {
  data: unknown
  /** Raw text, kept to tell whether a document changed. */
  text: string
  etag?: string
  lastModified?: string
}

/**
 * Fetches and parses a document. With `cache`, sends If-None-Match / If-Modified-Since and
 * returns null when the server answers 304 Not Modified.
 */
export async function fetchDocument(
  fetcher: Fetcher,
  url: string,
  cache?: { etag?: string; lastModified?: string }
): Promise<FetchedDocument | null> {
  const headers: Record<string, string> = {}
  if (cache?.etag) headers['If-None-Match'] = cache.etag
  if (cache?.lastModified) headers['If-Modified-Since'] = cache.lastModified
  const res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), ...(Object.keys(headers).length ? { headers } : {}) })
  if (res.status === 304) return null
  if (res.status === 404) throw new NotFoundError(`404 Not Found — ${url}`)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText || 'error'} — ${url}`)
  const text = await res.text()
  return {
    data: parseDocument(text, formatOf(url), url),
    text,
    etag: res.headers.get('etag') ?? undefined,
    lastModified: res.headers.get('last-modified') ?? undefined
  }
}

/** The first of `names` that exists in the folder `base` (a URL ending with "/"). */
export async function fetchFirst(fetcher: Fetcher, base: string, names: string[]): Promise<FetchedDocument & { url: string }> {
  const missing: string[] = []
  for (const name of names) {
    const url = new URL(name, base).href
    try {
      const doc = await fetchDocument(fetcher, url)
      if (doc) return { ...doc, url }
    } catch (e) {
      // file: links report a missing file as a network error rather than a 404.
      if (e instanceof NotFoundError || (url.startsWith('file:') && /not found|ENOENT|FILE_NOT_FOUND|404/i.test((e as Error).message))) {
        missing.push(name)
        continue
      }
      throw e
    }
  }
  throw new NotFoundError(`No ${missing.join(', ')} in ${base}`)
}
