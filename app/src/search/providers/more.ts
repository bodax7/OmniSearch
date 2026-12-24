// More free sources with public interfaces (no key, no account). Each one reports honestly when it refuses.
import { APP_UA, ProviderError, checkStatus, firstCountry, firstLang, http, json, plainQuery, remember, stripTags, type Ctx, type Provider, type Result } from '../core'
import { onSites, siteSearch } from './web'

const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s)
const langOf = (ctx: Ctx) => firstLang(ctx.params) || (hasArabic(ctx.params.q) ? 'ar' : 'en')
const xml = (t: string) => new DOMParser().parseFromString(t, 'application/xml')
const tag = (el: Element, name: string) => el.getElementsByTagName(name)[0]?.textContent?.trim() || ''
const day = (s?: string) => { if (!s) return undefined; const d = new Date(s); return isNaN(+d) ? undefined : d.toISOString().slice(0, 10) }

// ---------------------------------------------------------------- news
export function parseGoogleNews(text: string): Result[] {
  const doc = xml(text)
  if (doc.getElementsByTagName('parsererror').length) throw new ProviderError('error', 'Google News: unreadable answer')
  return Array.from(doc.getElementsByTagName('item')).map((it) => {
    const source = tag(it, 'source')
    let title = tag(it, 'title')
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3))
    return { url: tag(it, 'link'), title, snippet: source, provider: 'googlenews', date: day(tag(it, 'pubDate')), author: source || undefined }
  }).filter((r) => /^https?:/.test(r.url) && r.title)
}
export const googlenews: Provider = {
  id: 'googlenews', name: 'Google News', group: 'news', reach: 'native', caps: { country: true, language: true },
  async search(ctx) {
    const lang = langOf(ctx), cc = (firstCountry(ctx.params) || (lang === 'ar' ? 'EG' : 'US')).toUpperCase()
    const q = plainQuery(ctx.params) + (ctx.params.date === 'day' ? ' when:1d' : ctx.params.date === 'week' ? ' when:7d' : ctx.params.date === 'month' ? ' when:30d' : '')
    const u = new URLSearchParams({ q, hl: lang, gl: cc, ceid: `${cc}:${lang}` })
    const r = await http('https://news.google.com/rss/search?' + u, { signal: ctx.signal })
    remember('googlenews', r)
    checkStatus(r, 'Google News')
    return parseGoogleNews(r.text).slice(0, 30)
  },
}

export function parseBingNews(text: string): Result[] {
  const doc = xml(text)
  if (doc.getElementsByTagName('parsererror').length) throw new ProviderError('error', 'Bing News: unreadable answer')
  return Array.from(doc.getElementsByTagName('item')).map((it) => {
    let url = tag(it, 'link')
    try { const t = new URL(url).searchParams.get('url'); if (t?.startsWith('http')) url = t } catch { /* keep */ }
    const src = tag(it, 'News:Source') || tag(it, 'news:Source')
    return { url, title: tag(it, 'title'), snippet: stripTags(tag(it, 'description')), provider: 'bingnews', date: day(tag(it, 'pubDate')), author: src || undefined }
  }).filter((r) => /^https?:/.test(r.url) && r.title)
}
export const bingnews: Provider = {
  id: 'bingnews', name: 'Bing News', group: 'news', reach: 'native', caps: { country: true, language: true, date: true },
  async search(ctx) {
    const lang = langOf(ctx), cc = firstCountry(ctx.params)
    const u = new URLSearchParams({ q: plainQuery(ctx.params), format: 'rss', setlang: lang, ...(cc ? { cc } : {}) })
    const f = ({ day: '7', week: '8', month: '9', year: '', any: '' } as const)[ctx.params.date]
    if (f) u.set('qft', `interval="${f}"`)
    const r = await http('https://www.bing.com/news/search?' + u, { signal: ctx.signal })
    remember('bingnews', r)
    checkStatus(r, 'Bing News')
    return parseBingNews(r.text)
  },
}

// ---------------------------------------------------------------- social with their own public interfaces
interface BskyPost { uri: string; author: { handle: string; displayName?: string }; record: { text?: string; createdAt?: string } }
export function parseBluesky(d: { posts?: BskyPost[] }): Result[] {
  return (d.posts || []).map((p) => {
    const rkey = p.uri.split('/').pop()
    const text = p.record?.text || ''
    return { url: `https://bsky.app/profile/${p.author.handle}/post/${rkey}`, title: (p.author.displayName || p.author.handle) + ': ' + text.slice(0, 90), snippet: text, provider: 'bluesky', author: '@' + p.author.handle, date: day(p.record?.createdAt) }
  })
}
export const bluesky: Provider = {
  id: 'bluesky', name: 'Bluesky', group: 'social', reach: 'any', caps: { language: true },
  async search(ctx) {
    const lang = firstLang(ctx.params)
    const u = new URLSearchParams({ q: plainQuery(ctx.params), limit: '25', sort: 'top', ...(lang ? { lang } : {}) })
    const r = await http('https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?' + u, { signal: ctx.signal, ua: 'app', headers: { Accept: 'application/json' } })
    remember('bluesky', r)
    if (r.status === 401 || r.status === 403) { // their open search was closed: fall back to the web engines
      return siteSearch(plainQuery(ctx.params) + ' site:bsky.app', ctx, (rs) => rs.filter((x) => onSites(x.site ? 'https://' + x.site : x.url, ['bsky.app'])).map((x) => ({ ...x, provider: 'bluesky' })))
    }
    return parseBluesky(json(r, 'Bluesky'))
  },
}

interface LemmyView { post: { name: string; body?: string; url?: string; ap_id: string; published?: string }; community?: { name: string }; creator?: { name: string } }
export function parseLemmy(d: { posts?: LemmyView[] }): Result[] {
  return (d.posts || []).map((v) => ({
    url: v.post.ap_id, title: v.post.name, snippet: (v.post.body || v.post.url || '').slice(0, 300), provider: 'lemmy',
    author: v.community ? 'c/' + v.community.name : undefined, date: day(v.post.published),
  }))
}
export const lemmy: Provider = {
  id: 'lemmy', name: 'Lemmy', group: 'social', reach: 'any', caps: { paging: true },
  async search(ctx) {
    const u = new URLSearchParams({ q: plainQuery(ctx.params), type_: 'Posts', sort: 'TopAll', listing_type: 'All', limit: '20', page: String(ctx.page) })
    const r = await http('https://lemmy.world/api/v3/search?' + u, { signal: ctx.signal, ua: 'app', headers: { Accept: 'application/json' } })
    remember('lemmy', r)
    return parseLemmy(json(r, 'Lemmy'))
  },
}

// ---------------------------------------------------------------- video, images, audio
interface DmVideo { id: string; title: string; description?: string; url: string; thumbnail_360_url?: string; 'owner.screenname'?: string; created_time?: number }
export function parseDailymotion(d: { list?: DmVideo[] }): Result[] {
  return (d.list || []).map((v) => ({
    url: v.url, title: v.title, snippet: stripTags(v.description || '').slice(0, 300), provider: 'dailymotion',
    thumbnail: v.thumbnail_360_url, author: v['owner.screenname'], date: v.created_time ? new Date(v.created_time * 1000).toISOString().slice(0, 10) : undefined,
  }))
}
export const dailymotion: Provider = {
  id: 'dailymotion', name: 'Dailymotion', group: 'video', reach: 'any', caps: { language: true, country: true, paging: true, date: true },
  async search(ctx) {
    const lang = firstLang(ctx.params), cc = firstCountry(ctx.params)
    const u = new URLSearchParams({ search: plainQuery(ctx.params), fields: 'id,title,description,url,thumbnail_360_url,owner.screenname,created_time', limit: '20', page: String(ctx.page), ...(lang ? { languages: lang } : {}), ...(cc ? { country: cc } : {}) })
    const days = ({ day: 1, week: 7, month: 30, year: 365, any: 0 } as const)[ctx.params.date]
    if (days) u.set('created_after', String(Math.floor(Date.now() / 1000) - days * 86400))
    const r = await http('https://api.dailymotion.com/videos?' + u, { signal: ctx.signal, ua: 'app' })
    remember('dailymotion', r)
    return parseDailymotion(json(r, 'Dailymotion'))
  },
}

interface OvImage { title?: string; foreign_landing_url: string; url: string; thumbnail?: string; creator?: string; source?: string; license?: string }
export function parseOpenverse(d: { results?: OvImage[] }): Result[] {
  return (d.results || []).map((x) => ({
    url: x.foreign_landing_url, title: x.title || x.source || 'image', snippet: [x.source, x.license && 'CC ' + x.license.toUpperCase()].filter(Boolean).join(' · '),
    provider: 'openverse', thumbnail: x.thumbnail || x.url, author: x.creator,
  }))
}
export const openverse: Provider = {
  id: 'openverse', name: 'Openverse', group: 'images', reach: 'any', caps: { paging: true },
  async search(ctx) {
    const u = new URLSearchParams({ q: plainQuery(ctx.params), page_size: '20', page: String(ctx.page) })
    const r = await http('https://api.openverse.org/v1/images/?' + u, { signal: ctx.signal, ua: 'app' })
    remember('openverse', r)
    return parseOpenverse(json(r, 'Openverse'))
  },
}

interface ItPodcast { collectionName: string; artistName?: string; collectionViewUrl: string; artworkUrl100?: string; releaseDate?: string; primaryGenreName?: string }
export function parsePodcasts(d: { results?: ItPodcast[] }): Result[] {
  return (d.results || []).map((x) => ({ url: x.collectionViewUrl, title: x.collectionName, snippet: [x.artistName, x.primaryGenreName].filter(Boolean).join(' · '), provider: 'podcasts', thumbnail: x.artworkUrl100, author: x.artistName, date: day(x.releaseDate) }))
}
export const podcasts: Provider = {
  id: 'podcasts', name: 'Apple Podcasts', group: 'audio', reach: 'any', caps: { country: true },
  async search(ctx) {
    const u = new URLSearchParams({ term: plainQuery(ctx.params), media: 'podcast', limit: '20', country: firstCountry(ctx.params) || (hasArabic(ctx.params.q) ? 'EG' : 'US') })
    const r = await http('https://itunes.apple.com/search?' + u, { signal: ctx.signal, ua: 'app' })
    remember('podcasts', r)
    return parsePodcasts(json(r, 'Apple Podcasts'))
  },
}

// ---------------------------------------------------------------- books, Quran, papers
interface OlDoc { key: string; title: string; author_name?: string[]; first_publish_year?: number; cover_i?: number }
export function parseOpenLibrary(d: { docs?: OlDoc[] }): Result[] {
  return (d.docs || []).map((b) => ({
    url: 'https://openlibrary.org' + b.key, title: b.title, snippet: [b.author_name?.slice(0, 3).join('، '), b.first_publish_year].filter(Boolean).join(' · '),
    provider: 'openlibrary', author: b.author_name?.[0], thumbnail: b.cover_i ? `https://covers.openlibrary.org/b/id/${b.cover_i}-M.jpg` : undefined,
  }))
}
export const openlibrary: Provider = {
  id: 'openlibrary', name: 'Open Library', group: 'books', reach: 'any', caps: { paging: true, language: true },
  async search(ctx) {
    const lang = firstLang(ctx.params)
    const u = new URLSearchParams({ q: plainQuery(ctx.params), limit: '20', page: String(ctx.page), fields: 'key,title,author_name,first_publish_year,cover_i' })
    if (lang) u.set('lang', lang)
    const r = await http('https://openlibrary.org/search.json?' + u, { signal: ctx.signal, ua: 'app' })
    remember('openlibrary', r)
    return parseOpenLibrary(json(r, 'Open Library'))
  },
}

interface GbItem { id: string; volumeInfo: { title: string; authors?: string[]; description?: string; infoLink?: string; publishedDate?: string; imageLinks?: { thumbnail?: string } } }
export function parseGoogleBooks(d: { items?: GbItem[] }): Result[] {
  return (d.items || []).map(({ id, volumeInfo: v }) => ({
    url: v.infoLink || 'https://books.google.com/books?id=' + id, title: v.title, snippet: (v.description || v.authors?.join('، ') || '').slice(0, 300),
    provider: 'googlebooks', author: v.authors?.[0], date: v.publishedDate, thumbnail: v.imageLinks?.thumbnail?.replace(/^http:/, 'https:'),
  }))
}
export const googlebooks: Provider = {
  id: 'googlebooks', name: 'Google Books', group: 'books', reach: 'any', caps: { paging: true, language: true },
  async search(ctx) {
    const lang = firstLang(ctx.params)
    const u = new URLSearchParams({ q: plainQuery(ctx.params), maxResults: '20', startIndex: String((ctx.page - 1) * 20), ...(lang ? { langRestrict: lang } : {}) })
    const r = await http('https://www.googleapis.com/books/v1/volumes?' + u, { signal: ctx.signal, ua: 'app' })
    remember('googlebooks', r)
    if (r.status === 429) { // the free shared daily quota ran out: find the books through the web engines instead
      return siteSearch(plainQuery(ctx.params) + ' site:books.google.com', ctx, (rs) => rs.filter((x) => onSites(x.site ? 'https://' + x.site : x.url, ['books.google.com'])).map((x) => ({ ...x, provider: 'googlebooks' })))
    }
    return parseGoogleBooks(json(r, 'Google Books'))
  },
}

interface QuranHit { verse_key: string; text: string; translations?: { text: string; name?: string }[] }
export function parseQuran(d: { search?: { results?: QuranHit[] } }): Result[] {
  return (d.search?.results || []).map((v) => ({
    url: 'https://quran.com/' + v.verse_key.replace(':', '/'), title: 'آية ' + v.verse_key, snippet: stripTags(v.text) + (v.translations?.[0] ? ' — ' + stripTags(v.translations[0].text) : ''),
    provider: 'quran',
  }))
}
export const quran: Provider = {
  id: 'quran', name: 'القرآن الكريم (Quran.com)', group: 'knowledge', reach: 'any', caps: { paging: true },
  async search(ctx) {
    const u = new URLSearchParams({ q: plainQuery(ctx.params), size: '20', page: String(ctx.page), language: hasArabic(ctx.params.q) ? 'ar' : 'en' })
    const r = await http('https://api.quran.com/api/v4/search?' + u, { signal: ctx.signal, ua: 'app', headers: { Accept: 'application/json' } })
    remember('quran', r)
    return parseQuran(json(r, 'Quran.com'))
  },
}

interface CrWork { DOI: string; URL?: string; title?: string[]; author?: { given?: string; family?: string }[]; issued?: { 'date-parts'?: number[][] }; 'container-title'?: string[] }
export function parseCrossref(d: { message?: { items?: CrWork[] } }): Result[] {
  return (d.message?.items || []).filter((w) => w.title?.[0]).map((w) => {
    const dp = w.issued?.['date-parts']?.[0]
    return {
      url: w.URL || 'https://doi.org/' + w.DOI, title: stripTags(w.title![0]), provider: 'crossref',
      snippet: [w.author?.slice(0, 3).map((a) => [a.given, a.family].filter(Boolean).join(' ')).join('، '), w['container-title']?.[0]].filter(Boolean).join(' · '),
      date: dp?.[0] ? dp.map((n) => String(n).padStart(2, '0')).join('-') : undefined,
    }
  })
}
export const crossref: Provider = {
  id: 'crossref', name: 'Crossref', group: 'science', reach: 'any', caps: { paging: true, date: true },
  async search(ctx) {
    const u = new URLSearchParams({ query: plainQuery(ctx.params), rows: '20', offset: String((ctx.page - 1) * 20), mailto: 'omnisearch-app@users.noreply.github.com', select: 'DOI,URL,title,author,issued,container-title' })
    const days = ({ day: 1, week: 7, month: 30, year: 365, any: 0 } as const)[ctx.params.date]
    if (days) u.set('filter', 'from-pub-date:' + new Date(Date.now() - days * 86400000).toISOString().slice(0, 10))
    const r = await http('https://api.crossref.org/works?' + u, { signal: ctx.signal, ua: 'app', headers: { 'User-Agent': APP_UA } })
    remember('crossref', r)
    return parseCrossref(json(r, 'Crossref'))
  },
}
