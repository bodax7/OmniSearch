// General web search engines, read from their plain HTML pages (request shapes and page structure
// follow SearXNG's maintained engines). These only work from the Android app: browsers block them.
import ddgRegions from '../ddg-regions.json'
import { ProviderError, checkStatus, engineQuery, firstCountry, firstLang, html, http, lane, remember, txt, type Ctx, type Provider, type Result } from '../core'

const regions = ddgRegions as Record<string, string>

export function ddgRegion(country: string, lang: string): string {
  if (country) {
    const exact = regions[`${lang}-${country}`]
    if (exact) return exact
    const any = Object.entries(regions).find(([k]) => k.endsWith('-' + country))
    if (any) return any[1]
  }
  if (lang) { const l = Object.entries(regions).find(([k]) => k.startsWith(lang + '-')); if (l) return l[1] }
  return 'wt-wt'
}

export function parseDuckDuckGo(text: string): Result[] {
  const doc = html(text)
  if (doc.querySelector('form#challenge-form') || /anomaly-modal|Unfortunately, bots use DuckDuckGo/i.test(text)) throw new ProviderError('blocked', 'DuckDuckGo asked for a check')
  const out: Result[] = []
  doc.querySelectorAll('#links div.web-result, #links div.result').forEach((d) => {
    if (d.classList.contains('result--ad')) return
    const a = d.querySelector('h2 a, a.result__a') as HTMLAnchorElement | null
    let url = a?.getAttribute('href') || ''
    if (url.includes('duckduckgo.com/l/?')) { const u = new URL(url, 'https://duckduckgo.com').searchParams.get('uddg'); if (u) url = u }
    if (url.startsWith('//')) url = 'https:' + url
    if (!/^https?:\/\//.test(url)) return
    out.push({ url, title: txt(a), snippet: txt(d.querySelector('.result__snippet')), provider: 'duckduckgo' })
  })
  return out
}

export const duckduckgo: Provider = {
  id: 'duckduckgo', name: 'DuckDuckGo', group: 'web', reach: 'native', caps: { country: true, language: true, date: true, paging: false },
  async search(ctx: Ctx) { return ddgSearch(engineQuery(ctx.params), ctx) },
}
export async function ddgSearch(q: string, ctx: Ctx): Promise<Result[]> {
  const p = ctx.params
  const kl = ddgRegion(firstCountry(p), firstLang(p))
  const form: Record<string, string> = { q, b: '', kl }
  const df = ({ day: 'd', week: 'w', month: 'm', year: 'y', any: '' } as const)[p.date]
  if (df) form.df = df
  const r = await lane('duckduckgo', 1500, () => http('https://html.duckduckgo.com/html/', {
    method: 'POST', form, signal: ctx.signal,
    headers: { Referer: 'https://html.duckduckgo.com/', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-User': '?1', Cookie: `kl=${kl}${df ? '; df=' + df : ''}` },
  }))
  remember('duckduckgo', r)
  if (r.status === 202 || r.status === 303 || /bots use DuckDuckGo too|challenge-form/i.test(r.text)) return ddgLite(form, ctx)
  checkStatus(r, 'DuckDuckGo')
  const out = parseDuckDuckGo(r.text)
  if (!out.length && !/class="no-results"|No results\./i.test(r.text)) throw new ProviderError('error', 'DuckDuckGo: unexpected page')
  return out
}

export function parseDdgLite(text: string): Result[] {
  if (/bots use DuckDuckGo too|challenge-form/i.test(text)) throw new ProviderError('blocked', 'DuckDuckGo asked for a human check')
  const doc = html(text)
  const out: Result[] = []
  const links = Array.from(doc.querySelectorAll('a.result-link'))
  const snippets = Array.from(doc.querySelectorAll('td.result-snippet'))
  links.forEach((a, i) => {
    let url = a.getAttribute('href') || ''
    if (url.includes('duckduckgo.com/l/?')) { const u = new URL(url, 'https://duckduckgo.com').searchParams.get('uddg'); if (u) url = u }
    if (url.startsWith('//')) url = 'https:' + url
    if (/^https?:\/\//.test(url) && !/duckduckgo\.com\/y\.js/.test(url)) out.push({ url, title: txt(a), snippet: txt(snippets[i]), provider: 'duckduckgo' })
  })
  return out
}
async function ddgLite(form: Record<string, string>, ctx: Ctx): Promise<Result[]> {
  const r = await lane('duckduckgo', 1500, () => http('https://lite.duckduckgo.com/lite/', {
    method: 'POST', form: { q: form.q, kl: form.kl, ...(form.df ? { df: form.df } : {}) }, signal: ctx.signal,
    headers: { Referer: 'https://lite.duckduckgo.com/', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-User': '?1' },
  }))
  remember('duckduckgo', r)
  if (r.status === 202 || r.status === 303) throw new ProviderError('blocked', 'DuckDuckGo asked for a human check')
  checkStatus(r, 'DuckDuckGo')
  return parseDdgLite(r.text)
}

export function parseBing(text: string): Result[] {
  const doc = html(text)
  const out: Result[] = []
  doc.querySelectorAll('#b_results > li.b_algo').forEach((li) => {
    const a = li.querySelector('h2 a') as HTMLAnchorElement | null
    let href = a?.getAttribute('href') || ''
    const title = txt(a)
    if (!href || !title) return
    if (href.startsWith('https://www.bing.com/ck/a?')) {
      const u = new URL(href).searchParams.get('u')
      if (u?.startsWith('a1')) { try { href = b64url(u.slice(2)) } catch { /* keep the bing link */ } }
    }
    li.querySelectorAll('span.algoSlug_icon').forEach((s) => s.remove())
    const snippet = Array.from(li.querySelectorAll('p')).map(txt).join(' ').trim()
    out.push({ url: href, title, snippet, provider: 'bing' })
  })
  // Only when there are no results at all is a check page a refusal (normal pages also carry check scripts).
  if (!out.length && (doc.querySelector('#b_captcha') || /\/challenge\/verify|cf-turnstile/i.test(text))) throw new ProviderError('blocked', 'Bing asked for a check')
  return out
}
function b64url(s: string) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(b)
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}
export const bing: Provider = {
  id: 'bing', name: 'Bing', group: 'web', reach: 'native', caps: { country: true, language: true, date: true, paging: true },
  async search(ctx) { return bingSearch(engineQuery(ctx.params), ctx) },
}
export async function bingSearch(q: string, ctx: Ctx): Promise<Result[]> {
  const p = ctx.params
  const u = new URLSearchParams({ q, adlt: 'off' })
  const lang = firstLang(p), cc = firstCountry(p)
  if (lang) u.set('setlang', lang)
  if (cc && !['US', 'CN', 'RU'].includes(cc)) u.set('cc', cc.toLowerCase())
  if (ctx.page > 1) u.set('first', String((ctx.page - 1) * 10 + 1))
  const f = ({ day: 'ez1', week: 'ez2', month: 'ez3', year: '', any: '' } as const)[p.date]
  if (f) u.set('filters', `ex1:"${f}"`)
  if (p.date === 'year') { const d = Math.floor(Date.now() / 86400000); u.set('filters', `ex1:"ez5_${d - 365}_${d}"`) }
  const r = await lane('bing', 800, () => http('https://www.bing.com/search?' + u, { signal: ctx.signal, headers: { Cookie: lang ? `_EDGE_CD=m=${lang}&u=${lang}` : '' } }))
  remember('bing', r)
  checkStatus(r, 'Bing')
  const out = parseBing(r.text)
  if (!out.length && !/class="b_no"|There are no results/i.test(r.text)) throw new ProviderError('error', 'Bing: unexpected page')
  return out
}

export function parseGoogle(text: string, url: string): Result[] {
  if (/sorry\.google\.com|\/sorry\//.test(url) || (text.length < 2000 && text.includes('/sorry/'))) throw new ProviderError('blocked', 'Google asked for a check')
  const doc = html(text)
  const out: Result[] = []
  doc.querySelectorAll('div.zMzFAb').forEach((card) => {
    const a = card.querySelector('a.fuLhoc')
    if (!a) return
    const raw = a.getAttribute('href') || ''
    let url = '', site: string | undefined
    try {
      const u = new URL(raw, 'https://www.google.com'), t = u.searchParams.get('q')
      // Google now often hides the target inside a coded link; that link still opens the page, so keep it and show the visible address.
      if (t?.startsWith('http')) url = t
      else if (u.pathname === '/url') { url = u.href; site = txt(a.querySelector('span.dXDvrc, span.fYyStc')).split(/\s|›/)[0] || undefined }
      else url = u.href
    } catch { return }
    const title = txt(card.querySelector('span.CVA68e'))
    if (!title || !/^https?:/.test(url)) return
    const sn = card.querySelector('span.FrIlee span.fYyStc:not(.YVIcad)')
    out.push({ url, title, snippet: txt(sn), provider: 'google', ...(site ? { site } : {}) })
  })
  if (!out.length && /enablejs|Please click here if you are not redirected/i.test(text)) throw new ProviderError('blocked', 'Google refused a non-browser request')
  return out
}
export const google: Provider = {
  id: 'google', name: 'Google', group: 'web', reach: 'native', caps: { country: true, language: true, date: true, paging: true },
  async search(ctx) { return googleSearch(engineQuery(ctx.params), ctx) },
}
export async function googleSearch(q: string, ctx: Ctx): Promise<Result[]> {
  const p = ctx.params
  const lang = firstLang(p), cc = firstCountry(p)
  const args: [string, string][] = [['q', q], ['sca_esv', '1'], ['hl', lang || 'en'], ['lr', lang ? 'lang_' + lang : ''], ['cr', cc ? 'country' + cc : ''], ['ie', 'utf8'], ['oe', 'utf8']]
  if (ctx.page > 1) args.push(['start', String((ctx.page - 1) * 10)])
  const t = ({ day: 'd', week: 'w', month: 'm', year: 'y', any: '' } as const)[p.date]
  if (t) args.push(['tbs', 'qdr:' + t])
  args.push(['adtest', 'on'], ['adtest-useragent', 'SAMSUNG-GT-S5230'], ['adtest', 'preview'])
  const r = await lane('google', 1500, () => http('https://www.google.com/search?' + new URLSearchParams(args), { signal: ctx.signal, headers: { Accept: '*/*', Cookie: 'CONSENT=YES+' } }))
  remember('google', r)
  if (r.status === 302 || r.status === 429) throw new ProviderError('blocked', 'Google asked for a check')
  checkStatus(r, 'Google')
  return parseGoogle(r.text, r.url)
}

export function parseYahoo(text: string): Result[] {
  const doc = html(text)
  const out: Result[] = []
  doc.querySelectorAll('div.algo-sr, div.algo').forEach((d) => {
    const a = d.querySelector('div.compTitle a, h3 a')
    let url = a?.getAttribute('href') || ''
    const ru = url.indexOf('/RU=')
    if (ru > -1) { const start = url.indexOf('http', ru + 1); const ends = ['/RK', '/RS'].map((e) => url.lastIndexOf(e)).filter((x) => x > -1); if (start > 0 && ends.length) url = decodeURIComponent(url.slice(start, Math.min(...ends))) }
    const title = a?.getAttribute('aria-label') || txt(d.querySelector('h3')) || txt(a)
    if (!/^https?:/.test(url) || !title) return
    out.push({ url, title, snippet: txt(d.querySelector('.compText')), provider: 'yahoo' })
  })
  return out
}
export const yahoo: Provider = {
  id: 'yahoo', name: 'Yahoo', group: 'web', reach: 'native', caps: { language: true, date: true, paging: true },
  async search(ctx) { return yahooSearch(engineQuery(ctx.params), ctx) },
}
export async function yahooSearch(q: string, ctx: Ctx): Promise<Result[]> {
    const p = ctx.params
    const u = new URLSearchParams({ p: q })
    const t = ({ day: 'd', week: 'w', month: 'm', year: '', any: '' } as const)[p.date]
    if (t) u.set('btf', t)
    if (ctx.page > 1) { u.set('b', String(ctx.page * 7 + 1)); u.set('pz', '7') } else u.set('iscqry', '')
    const lang = firstLang(p)
    const sB = new URLSearchParams({ v: '1', vm: 'p', fl: '1', vl: 'lang_' + (lang || 'any'), pn: '10', rw: 'new', userset: '1' })
    let r = await lane('yahoo', 1000, () => http('https://search.yahoo.com/search?' + u, { signal: ctx.signal, headers: { Cookie: 'sB=' + encodeURIComponent(sB.toString()) } }))
    if (r.status >= 500) r = await lane('yahoo', 1000, () => http('https://search.yahoo.com/search?' + u, { signal: ctx.signal })) // retry without the settings cookie
    remember('yahoo', r)
    checkStatus(r, 'Yahoo')
    return parseYahoo(r.text)
}

/** Social platforms and other closed sites: searched through the public web engines with site:, so only posts those engines can see. */
export function siteProvider(id: string, name: string, sites: string[], group: Provider['group'] = 'social'): Provider {
  return {
    id, name, group, reach: 'native', caps: { country: true, language: true, date: true }, via: 'Bing / Yahoo / Google / DuckDuckGo',
    async search(ctx) {
      const q = engineQuery(ctx.params, { sites })
      const mine = (rs: Result[]) => rs.filter((x) => onSites(x.site ? 'https://' + x.site : x.url, sites)).map((x) => ({ ...x, provider: id }))
      return siteSearch(q, ctx, mine)
    },
  }
}

/** True when the address belongs to one of the sites (engines sometimes ignore site:). */
export function onSites(url: string, sites: string[]) {
  try { const h = new URL(url).hostname.toLowerCase(); return sites.some((s) => h === s || h.endsWith('.' + s)) } catch { return false }
}

// Engines for site: searches, best first. The one that last gave results moves to the front, so later searches are faster.
const SITE_ENGINES: Record<string, (q: string, ctx: Ctx) => Promise<Result[]>> = { bing: bingSearch, yahoo: yahooSearch, google: googleSearch, duckduckgo: ddgSearch }
let siteOrder = ['bing', 'yahoo', 'google', 'duckduckgo']
export async function siteSearch(q: string, ctx: Ctx, keep: (r: Result[]) => Result[]): Promise<Result[]> {
  const order = siteOrder.slice()
  let won = -1
  const r = await firstWorking(order.map((id, i) => async () => { const x = await SITE_ENGINES[id](q, ctx); if (keep(x).length) won = i; return x }), keep)
  if (won > 0) siteOrder = [order[won], ...order.filter((_, i) => i !== won)]
  return r
}

/** Tries engines in order and returns the first that gives matching results; empty only if every engine answered with nothing. */
export async function firstWorking(tries: (() => Promise<Result[]>)[], keep: (r: Result[]) => Result[]): Promise<Result[]> {
  let firstErr: unknown = null, answered = false
  for (const f of tries) {
    try { const r = keep(await f()); answered = true; if (r.length) return r } catch (e) { if (!firstErr) firstErr = e }
  }
  if (answered || !firstErr) return []
  throw firstErr
}
