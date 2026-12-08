import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Fetcher } from '../net'

/** Fetcher for tests: serves file: URLs from disk (Electron's net.fetch does this in the app). */
export const fileFetch: Fetcher = async (url) => {
  const u = new URL(url)
  if (u.protocol !== 'file:') throw new Error(`Only file: URLs in tests, got ${url}`)
  try {
    const data = await readFile(fileURLToPath(u))
    return new Response(data, { status: 200, headers: { 'content-length': String(data.length) } })
  } catch {
    return new Response('not found', { status: 404, statusText: 'Not Found' })
  }
}

export async function tempDir(): Promise<{ path: string; cleanup(): Promise<void> }> {
  const path = await mkdtemp(join(tmpdir(), 'launchplay-test-'))
  return { path, cleanup: () => rm(path, { recursive: true, force: true }) }
}

export const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url))
