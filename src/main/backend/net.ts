import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { once } from 'node:events'
import { finished } from 'node:stream/promises'

/** fetch() signature used by the backend. In Electron it is `net.fetch` (system proxy, file: URLs). */
export type Fetcher = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>

const TIMEOUT_MS = 30_000

export async function fetchJson(fetcher: Fetcher, url: string): Promise<unknown> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText || 'error'} — ${url}`)
  const text = await res.text()
  try {
    return JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    throw new Error(`Not a JSON document: ${url}`)
  }
}

/** Streams `url` into `dest` via a temp file. Returns the response content type. */
export async function download(
  fetcher: Fetcher,
  url: string,
  dest: string,
  opts: {
    signal?: AbortSignal
    onProgress?: (received: number, total: number) => void
    /** Speed limit in bytes per second. */
    limitBps?: number | null
  } = {}
): Promise<string | null> {
  const res = await fetcher(url, { signal: opts.signal ?? AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok || !res.body) throw new Error(`${res.status} ${res.statusText || 'error'} — ${url}`)
  await mkdir(dirname(dest), { recursive: true })
  const tmp = `${dest}.part`
  const total = Number(res.headers.get('content-length')) || 0
  const out = createWriteStream(tmp)
  const started = Date.now()
  let received = 0
  try {
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.length
      if (!out.write(value)) await once(out, 'drain')
      opts.onProgress?.(received, total)
      if (opts.limitBps) {
        // Sleep until the average speed drops back under the limit.
        const ahead = (received / opts.limitBps) * 1000 - (Date.now() - started)
        if (ahead > 0) await new Promise((r) => setTimeout(r, ahead))
      }
    }
    out.end()
    await finished(out)
    await rename(tmp, dest)
  } catch (e) {
    out.destroy()
    await rm(tmp, { force: true })
    throw e
  }
  return res.headers.get('content-type')
}
