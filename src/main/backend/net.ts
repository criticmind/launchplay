import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'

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
  opts: { signal?: AbortSignal; onProgress?: (received: number, total: number) => void } = {}
): Promise<string | null> {
  const res = await fetcher(url, { signal: opts.signal ?? AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok || !res.body) throw new Error(`${res.status} ${res.statusText || 'error'} — ${url}`)
  await mkdir(dirname(dest), { recursive: true })
  const tmp = `${dest}.part`
  const total = Number(res.headers.get('content-length')) || 0
  let received = 0
  const body = Readable.fromWeb(res.body as unknown as WebReadableStream)
  if (opts.onProgress)
    body.on('data', (chunk: Buffer) => {
      received += chunk.length
      opts.onProgress!(received, total)
    })
  try {
    await pipeline(body, createWriteStream(tmp))
    await rename(tmp, dest)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
  return res.headers.get('content-type')
}
