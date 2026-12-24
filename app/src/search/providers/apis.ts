// Sources with official, free, public interfaces (no key). Most of them also work inside a normal browser.
import { APP_UA, ProviderError, checkStatus, dateDays, engineQuery, firstLang, http, json, plainQuery, remember, sinceISO, stripTags, type Provider, type Result } from '../core'
import { bingSearch, ddgSearch, yahooSearch, googleSearch, onSites, firstWorking } from './web'

const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s)

export const wikipedia: Provider = {
  id: 'wikipedia', name: 'Wikipedia', group: 'knowledge', reach: 'any', caps: { language: true, paging: true },
  async search({ params, page, signal }) {
    const langs = params.languages.length ? params.languages.slice(0, 3) : hasArabic(params.q) ? ['ar', 'en'] : ['en']
    const all = await Promise.all(langs.map(async (lang) => {
      const u = new URLSearchParams({ action: 'query', list: 'search', srsearch: plainQuery(params), format: 'json', origin: '*', srlimit: '10', sroffset: String((page - 1) * 10), srprop: 'snippet|timestamp' })
      const r = await http(`https://${lang}.wikipedia.org/w/api.php?${u}`, { signal, ua: 'app', headers: { 'Api-User-Agent': APP_UA } })
      remember('wikipedia', r)
      const d = json<{ query?: { search: { title: string; snippet: string; timestamp?: string }[] } }>(r, 'Wikipedia')
      return (d.query?.search || []).map((x): Result => ({
        url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}`,
        title: x.title, snippet: stripTags(x.snippet), provider: 'wikipedia', date: x.timestamp?.slice(0, 10),
      }))
    }))
    return all.flat()
  },
}

export function parseYouTube(text: string): Result[] {
  const start = text.indexOf('ytInitialData = ')
  if (start < 0) { if (/consent\.youtube|before you continue/i.test(text)) throw new ProviderError('blocked', 'YouTube consent page'); return [] }
  const from = start + 'ytInitialData = '.length
  const end = text.indexOf(';</script>', from)
  let data: Record<string, unknown>
  try { data = JSON.parse(text.slice(from, end)) } catch { throw new ProviderError('error', 'YouTube: unreadable page') }
  const out: Result[] = []
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object') return
    if (Array.isArray(o)) { o.forEach(walk); return }
    const v = (o as Record<string, unknown>).videoRenderer as Record<string, any> | undefined // eslint-disable-line @typescript-eslint/no-explicit-any
    if (v?.videoId) {
      out.push({
        url: 'https://www.youtube.com/watch?v=' + v.videoId,
        title: (v.title?.runs || []).map((r: { text: string }) => r.text).join(''),
        snippet: (v.detailedMetadataSnippets?.[0]?.snippetText?.runs || v.descriptionSnippet?.runs || []).map((r: { text: string }) => r.text).join('') ||
          [v.viewCountText?.simpleText, v.lengthText?.simpleText].filter(Boolean).join(' · '),
        provider: 'youtube', author: v.ownerText?.runs?.[0]?.text, thumbnail: v.thumbnail?.thumbnails?.slice(-1)[0]?.url,
      })
      return
    }
    for (const k in o) walk((o as Record<string, unknown>)[k])
  }
  walk(data)
  return out
}
export const youtube: Provider = {
  id: 'youtube', name: 'YouTube', group: 'video', reach: 'native', caps: { date: true },
  async search({ params, signal }) {
    let url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(plainQuery(params))
    const sp = ({ day: 'Ag', week: 'Aw', month: 'BA', year: 'BQ', any: '' } as const)[params.date]
    if (sp) url += `&sp=EgII${sp}%253D%253D`
    const lang = firstLang(params)
    const r = await http(url, { signal, headers: { Cookie: 'CONSENT=YES+', 'Accept-Language': lang || 'en' } })
    remember('youtube', r)
    checkStatus(r, 'YouTube')
    return parseYouTube(r.text)
  },
}

export const reddit: Provider = {
  id: 'reddit', name: 'Reddit', group: 'social', reach: 'native', caps: { date: true, paging: false },
  async search({ params, signal }) {
    const t = ({ day: 'day', week: 'week', month: 'month', year: 'year', any: 'all' } as const)[params.date]
    const r = await http(`https://www.reddit.com/search.json?q=${encodeURIComponent(plainQuery(params))}&limit=25&sort=relevance&t=${t}&raw_json=1`, { signal, ua: 'app', headers: { Accept: 'application/json' } })
    remember('reddit', r)
    if (r.status === 403 || r.status === 429) {
      // Reddit refuses apps without an account: fall back to its public posts that the web engines can see.
      const q = engineQuery(params, { sites: ['reddit.com'] })
      const ctx = { params, page: 1, signal }
      const mine = (rs: Result[]) => rs.filter((i) => onSites(i.site ? 'https://' + i.site : i.url, ['reddit.com'])).map((i) => ({ ...i, provider: 'reddit' }))
      return firstWorking([() => bingSearch(q, ctx), () => yahooSearch(q, ctx), () => googleSearch(q, ctx), () => ddgSearch(q, ctx)], mine)
    }
    const d = json<{ data?: { children: { data: { permalink: string; title: string; selftext?: string; subreddit_name_prefixed: string; created_utc: number; thumbnail?: string } }[] } }>(r, 'Reddit')
    return (d.data?.children || []).map(({ data: x }) => ({
      url: 'https://www.reddit.com' + x.permalink, title: x.title, snippet: (x.selftext || '').slice(0, 300), provider: 'reddit',
      author: x.subreddit_name_prefixed, date: new Date(x.created_utc * 1000).toISOString().slice(0, 10),
    }))
  },
}

export const github: Provider = {
  id: 'github', name: 'GitHub', group: 'code', reach: 'any', caps: { date: true, paging: true },
  async search({ params, page, signal }) {
    let q = plainQuery(params)
    const since = sinceISO(params.date)
    if (since) q += ' pushed:>' + since
    const r = await http(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=20&page=${page}`, { signal, ua: 'app', headers: { Accept: 'application/vnd.github+json' } })
    if (r.status === 403 && /rate limit/i.test(r.text)) throw new ProviderError('rate_limited', 'GitHub: limit reached, try in a minute')
    const d = json<{ items?: { html_url: string; full_name: string; description: string | null; pushed_at: string; stargazers_count: number; language: string | null }[] }>(r, 'GitHub')
    return (d.items || []).map((x) => ({ url: x.html_url, title: x.full_name, snippet: [x.description, x.language, '★ ' + x.stargazers_count].filter(Boolean).join(' · '), provider: 'github', date: x.pushed_at.slice(0, 10) }))
  },
}

export const stackoverflow: Provider = {
  id: 'stackoverflow', name: 'Stack Overflow', group: 'code', reach: 'any', caps: { date: true, paging: true },
  async search({ params, page, signal }) {
    const u = new URLSearchParams({ order: 'desc', sort: 'relevance', q: plainQuery(params, false), site: 'stackoverflow', pagesize: '20', page: String(page) })
    const n = dateDays(params.date)
    if (n) u.set('fromdate', String(Math.floor(Date.now() / 1000) - n * 86400))
    const d = json<{ items?: { link: string; title: string; tags: string[]; creation_date: number; answer_count: number }[] }>(await http('https://api.stackexchange.com/2.3/search/advanced?' + u, { signal, ua: 'app' }), 'Stack Overflow')
    return (d.items || []).map((x) => ({ url: x.link, title: stripTags(x.title), snippet: x.tags.join(', ') + ' · ' + x.answer_count + ' answers', provider: 'stackoverflow', date: new Date(x.creation_date * 1000).toISOString().slice(0, 10) }))
  },
}

export const hackernews: Provider = {
  id: 'hackernews', name: 'Hacker News', group: 'social', reach: 'any', caps: { date: true, paging: true },
  async search({ params, page, signal }) {
    const u = new URLSearchParams({ query: plainQuery(params, false), tags: 'story', hitsPerPage: '20', page: String(page - 1) })
    const n = dateDays(params.date)
    if (n) u.set('numericFilters', 'created_at_i>' + (Math.floor(Date.now() / 1000) - n * 86400))
    const d = json<{ hits?: { objectID: string; title: string; url?: string; points: number; created_at: string; author: string }[] }>(await http('https://hn.algolia.com/api/v1/search?' + u, { signal, ua: 'app' }), 'Hacker News')
    return (d.hits || []).filter((x) => x.title).map((x) => ({ url: x.url || 'https://news.ycombinator.com/item?id=' + x.objectID, title: x.title, snippet: x.points + ' points · ' + x.author, provider: 'hackernews', date: x.created_at.slice(0, 10) }))
  },
}

export const openalex: Provider = {
  id: 'openalex', name: 'OpenAlex (papers)', group: 'science', reach: 'any', caps: { date: true, language: true, paging: true },
  async search({ params, page, signal }) {
    const filters: string[] = []
    const since = sinceISO(params.date)
    if (since) filters.push('from_publication_date:' + since)
    if (params.languages[0]) filters.push('language:' + params.languages[0])
    const u = new URLSearchParams({ search: plainQuery(params, false), 'per-page': '20', page: String(page), mailto: 'omnisearch-app@users.noreply.github.com' })
    if (filters.length) u.set('filter', filters.join(','))
    const ra = await http('https://api.openalex.org/works?' + u, { signal, ua: 'app' })
    remember('openalex', ra)
    const d = json<{ results?: { id: string; doi: string | null; display_name: string; publication_date: string; primary_location?: { landing_page_url?: string; source?: { display_name?: string } }; authorships?: { author: { display_name: string } }[] }[] }>(ra, 'OpenAlex')
    return (d.results || []).map((x) => ({
      url: x.doi || x.primary_location?.landing_page_url || x.id, title: x.display_name || '',
      snippet: [x.authorships?.slice(0, 3).map((a) => a.author.display_name).join('، '), x.primary_location?.source?.display_name].filter(Boolean).join(' · '),
      provider: 'openalex', date: x.publication_date,
    })).filter((x) => x.title)
  },
}

export function parseArxiv(xml: string): Result[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  return Array.from(doc.getElementsByTagName('entry')).map((e) => {
    const g = (t: string) => (e.getElementsByTagName(t)[0]?.textContent || '').replace(/\s+/g, ' ').trim()
    return { url: g('id'), title: g('title'), snippet: g('summary').slice(0, 300), provider: 'arxiv', date: g('published').slice(0, 10), author: Array.from(e.getElementsByTagName('name')).slice(0, 3).map((n) => n.textContent).join('، ') }
  }).filter((x) => x.url && x.title)
}
export const arxiv: Provider = {
  id: 'arxiv', name: 'arXiv', group: 'science', reach: 'native', caps: { paging: true },
  async search({ params, page, signal }) {
    const q = params.mode === 'exact' ? `all:"${params.q.replace(/"/g, '')}"` : params.q.trim().split(/\s+/).map((w) => 'all:' + w).join(params.mode === 'any' ? '+OR+' : '+AND+')
    const r = await http(`https://export.arxiv.org/api/query?search_query=${q}&start=${(page - 1) * 20}&max_results=20`, { signal, ua: 'app' })
    checkStatus(r, 'arXiv')
    return parseArxiv(r.text)
  },
}

export const pubmed: Provider = {
  id: 'pubmed', name: 'PubMed', group: 'science', reach: 'any', caps: { date: true, paging: true },
  async search({ params, page, signal }) {
    const u = new URLSearchParams({ db: 'pubmed', term: plainQuery(params), retmode: 'json', retmax: '20', retstart: String((page - 1) * 20) })
    const n = dateDays(params.date)
    if (n) { u.set('datetype', 'pdat'); u.set('reldate', String(n)) }
    const s = json<{ esearchresult?: { idlist: string[] } }>(await http('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?' + u, { signal, ua: 'app' }), 'PubMed')
    const ids = s.esearchresult?.idlist || []
    if (!ids.length) return []
    const d = json<{ result?: Record<string, { title?: string; pubdate?: string; source?: string; authors?: { name: string }[] }> }>(await http(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`, { signal, ua: 'app' }), 'PubMed')
    return ids.map((id) => { const x = d.result?.[id] || {}; return { url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`, title: x.title || id, snippet: [x.authors?.slice(0, 3).map((a) => a.name).join('، '), x.source].filter(Boolean).join(' · '), provider: 'pubmed', date: x.pubdate } })
  },
}

export const archive: Provider = {
  id: 'archive', name: 'Internet Archive', group: 'archive', reach: 'any', caps: { date: true, paging: true },
  async search({ params, page, signal }) {
    let q = plainQuery(params)
    const since = sinceISO(params.date)
    if (since) q += ` AND date:[${since} TO null]`
    const u = new URLSearchParams({ q, rows: '20', page: String(page), output: 'json' })
    for (const f of ['identifier', 'title', 'description', 'mediatype', 'date', 'creator']) u.append('fl[]', f)
    const d = json<{ response?: { docs: { identifier: string; title?: string | string[]; description?: string | string[]; mediatype?: string; date?: string; creator?: string | string[] }[] } }>(await http('https://archive.org/advancedsearch.php?' + u, { signal, ua: 'app' }), 'Internet Archive')
    const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v) || ''
    return (d.response?.docs || []).map((x) => ({ url: 'https://archive.org/details/' + x.identifier, title: one(x.title) || x.identifier, snippet: [x.mediatype, stripTags(one(x.description)).slice(0, 250)].filter(Boolean).join(' · '), provider: 'archive', date: x.date?.slice(0, 10), author: one(x.creator) }))
  },
}
