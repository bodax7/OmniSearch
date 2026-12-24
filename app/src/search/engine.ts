// Runs one search across the chosen sources in parallel, then merges, de-duplicates and ranks the results.
import type { SearchParams } from '../lib/types'
import { ProviderError, isNative, words, type Provider, type Result, type State } from './core'
import { archive, arxiv, github, hackernews, openalex, pubmed, reddit, stackoverflow, wikipedia, youtube } from './providers/apis'
import { bing, duckduckgo, google, siteProvider, yahoo } from './providers/web'
import { bingnews, bluesky, crossref, dailymotion, googlebooks, googlenews, lemmy, openlibrary, openverse, podcasts, quran } from './providers/more'

export const PROVIDERS: Provider[] = [
  duckduckgo, bing, google, yahoo,
  googlenews, bingnews,
  wikipedia, quran, youtube, dailymotion, reddit, bluesky, lemmy,
  siteProvider('telegram', 'Telegram', ['t.me']),
  siteProvider('x', 'X (Twitter)', ['x.com', 'twitter.com']),
  siteProvider('facebook', 'Facebook', ['facebook.com']),
  siteProvider('instagram', 'Instagram', ['instagram.com']),
  siteProvider('tiktok', 'TikTok', ['tiktok.com']),
  siteProvider('linkedin', 'LinkedIn', ['linkedin.com']),
  siteProvider('threads', 'Threads', ['threads.net', 'threads.com']),
  siteProvider('pinterest', 'Pinterest', ['pinterest.com']),
  siteProvider('quora', 'Quora', ['quora.com']),
  siteProvider('medium', 'Medium', ['medium.com']),
  siteProvider('whatsapp', 'قنوات واتساب', ['whatsapp.com']),
  openverse, podcasts, openlibrary, googlebooks,
  hackernews, github, stackoverflow, openalex, crossref, arxiv, pubmed, archive,
]
export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id)

// ------------------------------------------------------------------ which sources are switched on
const SKEY = 'omni.sources.v1'
const DEFAULT_OFF = ['google', 'linkedin', 'pubmed', 'arxiv'] // slow or often refusing; one tap turns them on
export function disabledSources(): string[] {
  try { const v = JSON.parse(localStorage.getItem(SKEY) || 'null'); return Array.isArray(v) ? v : DEFAULT_OFF } catch { return DEFAULT_OFF }
}
export function setDisabledSources(ids: string[]) { try { localStorage.setItem(SKEY, JSON.stringify(ids)) } catch { /* memory only */ } }

/** Sources for this search: the ones picked in the search, else every switched-on one. */
export function pickProviders(p: SearchParams): Provider[] {
  if (p.providers.length) return p.providers.map(providerById).filter(Boolean) as Provider[]
  const off = new Set(disabledSources())
  return PROVIDERS.filter((x) => !off.has(x.id))
}

// ------------------------------------------------------------------ text matching (Arabic aware)
export function norm(s: string) {
  return s.toLowerCase().normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // tashkeel, tatweel
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ').trim()
}
export type Match = 'exact' | 'all' | 'some' | 'none'
export function matchLevel(r: Pick<Result, 'title' | 'snippet' | 'url'>, p: SearchParams): Match {
  const hay = norm(r.title + ' ' + r.snippet + ' ' + decodeURIComponentSafe(r.url))
  const phrase = norm(p.q.replace(/"/g, ''))
  if (phrase && hay.includes(phrase)) return 'exact'
  const ws = words(p.q).map((w) => norm(w.replace(/"/g, ''))).filter(Boolean)
  const hits = ws.filter((w) => hay.includes(w)).length
  if (ws.length && hits === ws.length) return 'all'
  return hits ? 'some' : 'none'
}
const decodeURIComponentSafe = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
export function excluded(r: Result, p: SearchParams) {
  const hay = norm(r.title + ' ' + r.snippet)
  return (p.exclude || []).some((x) => x.trim() && hay.includes(norm(x)))
}

// ------------------------------------------------------------------ duplicates
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref|ref_src|si|spm|_hsenc|_hsmi|yclid)$/i
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw)
    u.protocol = 'https:'
    u.hostname = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '')
    u.hash = ''
    for (const k of Array.from(u.searchParams.keys())) if (TRACKING.test(k)) u.searchParams.delete(k)
    u.searchParams.sort()
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.replace(/\/+$/, '')
    const s = u.toString()
    return u.pathname === '/' && !u.search ? s.replace(/\/$/, '') : s
  } catch { return raw }
}

export interface Item extends Result {
  key: string
  sources: string[] // every provider that returned it
  score: number
  match: Match
}
export interface Status { id: string; state: State | 'running'; count: number; ms: number; message?: string }

export function merge(lists: { id: string; results: Result[] }[], p: SearchParams, mergeDuplicates = true): Item[] {
  const map = new Map<string, Item>()
  const out: Item[] = []
  for (const { id, results } of lists) {
    results.forEach((r, i) => {
      if (!r.url || excluded(r, p)) return
      const key = mergeDuplicates ? canonicalUrl(r.url) : id + '|' + r.url
      const rrf = 1 / (60 + i)
      const have = map.get(key)
      if (have) {
        if (!have.sources.includes(id)) { have.sources.push(id); have.score += rrf }
        if (r.snippet.length > have.snippet.length) have.snippet = r.snippet
        have.date = have.date || r.date
        have.thumbnail = have.thumbnail || r.thumbnail
        return
      }
      const it: Item = { ...r, key, sources: [id], score: rrf, match: matchLevel(r, p) }
      map.set(key, it); out.push(it)
    })
  }
  const bonus: Record<Match, number> = { exact: 0.02, all: 0.01, some: 0, none: -0.005 }
  for (const it of out) it.score += bonus[it.match] + (it.sources.length - 1) * 0.004
  return out.sort((a, b) => b.score - a.score)
}

// ------------------------------------------------------------------ running a search
export interface RunState { items: Item[]; statuses: Status[]; done: boolean }

export async function runSearch(p: SearchParams, page: number, onUpdate: (s: RunState) => void, signal: AbortSignal, opts: { merge?: boolean; concurrency?: number } = {}) {
  const providers = pickProviders(p)
  const native = isNative()
  const statuses: Status[] = providers.map((x) => ({ id: x.id, state: 'running', count: 0, ms: 0 }))
  const lists: { id: string; results: Result[] }[] = []
  const emit = (done = false) => onUpdate({ items: merge(lists, p, opts.merge !== false), statuses: statuses.map((s) => ({ ...s })), done })
  emit()
  const queue = providers.slice()
  const worker = async () => {
    for (let prov = queue.shift(); prov; prov = queue.shift()) {
      const st = statuses.find((s) => s.id === prov!.id)!
      if (signal.aborted) { st.state = 'skipped'; continue }
      if (prov.reach === 'native' && !native) { st.state = 'needs_app'; emit(); continue }
      if (page > 1 && !prov.caps.paging) { st.state = 'skipped'; st.message = 'no more pages'; emit(); continue }
      const t0 = Date.now()
      try {
        const res = await prov.search({ params: p, page, signal })
        st.ms = Date.now() - t0
        st.count = res.length
        st.state = res.length ? 'ok' : 'empty'
        lists.push({ id: prov.id, results: res })
      } catch (e) {
        st.ms = Date.now() - t0
        st.state = e instanceof ProviderError ? e.state : 'error'
        st.message = e instanceof Error ? e.message : String(e)
      }
      emit()
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 6, providers.length) }, worker))
  emit(true)
}
