// Search core: what a provider is, how a request is made, how a query is written for engines.
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import type { SearchParams } from '../lib/types'

export type Group = 'web' | 'news' | 'social' | 'video' | 'images' | 'audio' | 'knowledge' | 'books' | 'science' | 'code' | 'archive'
export const GROUPS: Group[] = ['web', 'news', 'social', 'video', 'images', 'audio', 'knowledge', 'books', 'science', 'code', 'archive']
export type State = 'ok' | 'empty' | 'blocked' | 'rate_limited' | 'error' | 'timeout' | 'needs_app' | 'skipped'

export interface Result {
  url: string
  title: string
  snippet: string
  provider: string
  date?: string // only when the source gives one
  thumbnail?: string
  author?: string
  site?: string // shown address when the link is the engine's own redirect
}
export interface Caps { country?: boolean; language?: boolean; date?: boolean; paging?: boolean }
export interface Ctx { params: SearchParams; page: number; signal: AbortSignal }

export interface Provider {
  id: string
  name: string
  group: Group
  /** 'native': only the Android app can read it (the browser blocks it). 'any': works in the browser too. */
  reach: 'native' | 'any'
  caps: Caps
  /** Throws ProviderError for blocked / rate limited, any other error is reported as "error". */
  search(ctx: Ctx): Promise<Result[]>
  via?: string // for social sources searched through a general engine
}

export class ProviderError extends Error {
  state: State
  constructor(state: State, msg: string) { super(msg); this.state = state }
}

export const isNative = () => Capacitor.isNativePlatform()

// Web engines get the desktop page (same as SearXNG); official APIs get an honest app name with a contact link,
// which Wikipedia and others require from automated users.
export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0'
export const APP_UA = 'OmniSearch/0.2 (Android; personal search app; +https://github.com/bodax7/OmniSearch)'

export interface HttpOpts { method?: 'GET' | 'POST'; headers?: Record<string, string>; form?: Record<string, string>; timeout?: number; signal?: AbortSignal; ua?: 'browser' | 'app' }

/** Last answer per source, kept so the source test can show what the site actually sent. */
export const lastAnswer = new Map<string, { status: number; url: string; sample: string; raw: string }>()
export function remember(id: string, r: HttpRes) {
  // Start the raw sample where results usually begin, so the page structure can be checked.
  const marks = ['b_algo', '/url?q=', 'result__a', 'result-link'].map((m) => r.text.indexOf(m)).filter((i) => i > -1)
  const at = marks.length ? Math.max(0, Math.min(...marks) - 400) : Math.max(0, r.text.search(/<body/i))
  const raw = r.text.slice(at, at + 200000).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/gi, '').replace(/\s+/g, ' ')
  const sample = r.text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
  lastAnswer.set(id, { status: r.status, url: r.url, sample, raw: raw.slice(0, 2500) })
}

/** One request at a time per site, with a gap, so engines don't take us for a robot. */
const lanes = new Map<string, Promise<unknown>>()
export function lane<T>(key: string, gapMs: number, f: () => Promise<T>): Promise<T> {
  const prev = lanes.get(key) || Promise.resolve()
  const run = prev.catch(() => {}).then(f)
  lanes.set(key, run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, gapMs))))
  return run
}
export interface HttpRes { status: number; text: string; url: string }

/** One HTTP call. In the Android app it goes out natively from the phone (no browser limits); in a browser it is a normal fetch. */
export async function http(url: string, o: HttpOpts = {}): Promise<HttpRes> {
  const timeout = o.timeout ?? 12000
  const body = o.form ? new URLSearchParams(o.form).toString() : undefined
  const headers: Record<string, string> = { Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', ...(o.headers || {}) }
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded'
  if (o.signal?.aborted) throw new ProviderError('skipped', 'cancelled')
  if (isNative()) {
    headers['User-Agent'] = headers['User-Agent'] || (o.ua === 'app' ? APP_UA : BROWSER_UA)
    if (o.ua !== 'app') { headers['Accept-Language'] = headers['Accept-Language'] || 'en-US,en;q=0.7,ar;q=0.5'; headers['Sec-Fetch-Dest'] = 'document'; headers['Sec-Fetch-Mode'] = 'navigate' }
    const p = CapacitorHttp.request({ url, method: o.method || 'GET', headers, data: body, responseType: 'text', connectTimeout: timeout, readTimeout: timeout })
    const r = await withTimeout(p, timeout + 1000, o.signal)
    return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data), url: r.url || url }
  }
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeout)
  o.signal?.addEventListener('abort', () => ctl.abort())
  try {
    const r = await fetch(url, { method: o.method || 'GET', headers: body ? { 'Content-Type': headers['Content-Type'] } : undefined, body, signal: ctl.signal, credentials: 'omit' })
    return { status: r.status, text: await r.text(), url: r.url || url }
  } catch (e) {
    if (ctl.signal.aborted) throw new ProviderError(o.signal?.aborted ? 'skipped' : 'timeout', 'timeout')
    throw e
  } finally { clearTimeout(t) }
}
function withTimeout<T>(p: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new ProviderError('timeout', 'timeout')), ms)
    signal?.addEventListener('abort', () => { clearTimeout(t); rej(new ProviderError('skipped', 'cancelled')) })
    p.then((v) => { clearTimeout(t); res(v) }, (e) => { clearTimeout(t); rej(e) })
  })
}

/** Status codes that mean "the source refused us" rather than "nothing found". */
export function checkStatus(r: HttpRes, name: string) {
  if (r.status === 429) throw new ProviderError('rate_limited', name + ': too many requests')
  if (r.status === 403 || r.status === 503) throw new ProviderError('blocked', name + ': refused (' + r.status + ')')
  if (r.status >= 400) throw new ProviderError('error', name + ': HTTP ' + r.status)
}
export function json<T = unknown>(r: HttpRes, name: string): T {
  checkStatus(r, name)
  try { return JSON.parse(r.text) as T } catch { throw new ProviderError('error', name + ': unreadable answer') }
}
export function html(text: string) { return new DOMParser().parseFromString(text, 'text/html') }
export const txt = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim()
export const stripTags = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()

// ------------------------------------------------------------------ writing the query

/** Splits the user's text into words, keeping "quoted phrases" as one piece. */
export function words(q: string): string[] {
  const out: string[] = []
  const re = /"([^"]+)"|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(q))) out.push(m[1] ? '"' + m[1] + '"' : m[2])
  return out
}

/** The query in standard engine syntax: "exact phrase", a OR b, -excluded, site:… */
export function engineQuery(p: SearchParams, extra: { sites?: string[]; filetypes?: string[] } = {}): string {
  const q = p.q.trim()
  let core: string
  switch (p.mode) {
    case 'exact': core = '"' + q.replace(/"/g, '') + '"'; break
    case 'any': core = words(q).join(' OR '); break
    case 'all': core = words(q).join(' '); break // engines require every word by default; results are also checked locally
    default: core = q
  }
  const parts = [core]
  for (const x of p.exclude || []) if (x.trim()) parts.push('-' + (x.includes(' ') ? '"' + x.trim() + '"' : x.trim()))
  if (extra.sites?.length) parts.push(extra.sites.length === 1 ? 'site:' + extra.sites[0] : '(' + extra.sites.map((s) => 'site:' + s).join(' OR ') + ')')
  if (extra.filetypes?.length) parts.push(extra.filetypes.length === 1 ? 'filetype:' + extra.filetypes[0] : '(' + extra.filetypes.map((s) => 'filetype:' + s).join(' OR ') + ')')
  return parts.join(' ')
}

/** Plain words for sources that have no operators (APIs): exact mode keeps quotes when the API understands them. */
export function plainQuery(p: SearchParams, quotes = true): string {
  const q = p.q.trim()
  return p.mode === 'exact' && quotes ? '"' + q.replace(/"/g, '') + '"' : q.replace(/"/g, '')
}

export const firstLang = (p: SearchParams) => p.languages[0] || ''
export const firstCountry = (p: SearchParams) => p.countries[0] || ''

/** Days ago for the date filter, or 0 for any time. */
export const dateDays = (d: SearchParams['date']) => ({ any: 0, day: 1, week: 7, month: 30, year: 365 })[d]
export function sinceISO(d: SearchParams['date']) {
  const n = dateDays(d)
  if (!n) return ''
  const t = new Date(Date.now() - n * 86400000)
  return t.toISOString().slice(0, 10)
}
