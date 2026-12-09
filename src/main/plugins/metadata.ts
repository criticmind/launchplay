import { METADATA_PLUGIN } from '../../shared/builtin-plugins'
import {
  expandTemplate,
  metadataSlug,
  parseMetadataResponse,
  parseSources,
  rankCandidates,
  sourceLabel,
  type MetadataCandidate,
  type MetadataResult
} from '../../shared/metadata'
import type { Fetcher } from '../backend/net'
import type { LauncherPlugin, PluginContext } from './types'

/**
 * Built-in metadata lookup. Its options hold a list of source URL templates; a search sends
 * a GET to every source at once and merges the answers (docs/metadata.md).
 */

/** GETs a JSON document; null when the source answers 404 (a static source without that game). */
async function getJson(fetcher: Fetcher, url: string, timeoutMs: number): Promise<unknown | null> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`${res.status} ${res.statusText || 'error'}`)
  const text = await res.text()
  try {
    return JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    throw new Error('The answer is not JSON')
  }
}

const timeoutOf = (ctx: PluginContext) => Math.max(2, Number(ctx.config.timeout) || 15) * 1000

async function fetchFrom(template: string, requestUrl: string, ctx: PluginContext): Promise<{ name: string; results: MetadataCandidate[] }> {
  const raw = await getJson(ctx.fetch, requestUrl, timeoutOf(ctx))
  if (raw === null) return { name: sourceLabel(template), results: [] }
  const { provider, results } = parseMetadataResponse(raw, requestUrl)
  const name = provider?.name ?? sourceLabel(template)
  return { name, results: results.map((r) => ({ ...r, source: { template, name, requestUrl } })) }
}

const sameGame = (a: MetadataResult, id: string | undefined, title: string) => (id && a.id ? a.id === id : metadataSlug(a.title) === metadataSlug(title))

export const metadataPlugin: LauncherPlugin = {
  descriptor: METADATA_PLUGIN,

  async check(ctx) {
    return parseSources(ctx.config.sources).length ? { state: 'ready' } : { state: 'unavailable', message: 'Add at least one source link' }
  },

  async searchMetadata(q, ctx) {
    const all = parseSources(ctx.config.sources)
    const templates = q.sources?.length ? all.filter((s) => q.sources!.includes(s)) : all
    if (!templates.length) throw new Error('No metadata sources: add one in the plugin settings')
    const query = q.query.trim() || q.gameName?.trim() || ''
    if (!query) throw new Error('Type what to search for')
    const max = Math.max(1, Number(ctx.config.maxResults) || 10)
    const answers = await Promise.all(
      templates.map(async (template) => {
        try {
          const { name, results } = await fetchFrom(template, expandTemplate(template, { query, gameName: q.gameName, gameId: q.gameId }), ctx)
          return { template, name, results: results.slice(0, max) }
        } catch (e) {
          const err = e as Error
          return { template, name: sourceLabel(template), results: [], error: err.name === 'TimeoutError' ? 'No answer in time' : err.message }
        }
      })
    )
    return {
      results: rankCandidates(
        answers.map((a) => a.results),
        query
      ),
      sources: answers.map(({ template, name, results, error }) => ({ template, name, count: results.length, ...(error ? { error } : {}) }))
    }
  },

  async lookupMetadata(link, ctx) {
    // A result's own link is the most precise; otherwise search again and find the same game.
    const url = link.ref ?? expandTemplate(link.template, { query: link.query, gameName: link.title })
    const { results } = await fetchFrom(link.template, url, ctx)
    return results.find((r) => sameGame(r, link.resultId, link.title)) ?? (link.ref ? (results[0] ?? null) : null)
  }
}
