// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { engineQuery, plainQuery, words, ProviderError, type Provider } from '../core'
import { canonicalUrl, matchLevel, merge, norm, runSearch, type RunState } from '../engine'
import { ddgRegion, parseBing, parseDuckDuckGo, parseGoogle, parseYahoo } from '../providers/web'
import { parseArxiv, parseYouTube } from '../providers/apis'
import type { SearchParams } from '../../lib/types'

const P = (q: string, x: Partial<SearchParams> = {}): SearchParams => ({ q, mode: 'approx', exclude: [], countries: [], languages: [], date: 'any', types: [], providers: [], ...x })

describe('query writing', () => {
  it('keeps quoted phrases as one word', () => expect(words('a "b c" d')).toEqual(['a', '"b c"', 'd']))
  it('exact puts the whole text in quotes', () => expect(engineQuery(P('برامج "محاسبة" مجانية', { mode: 'exact' }))).toBe('"برامج محاسبة مجانية"'))
  it('any joins with OR', () => expect(engineQuery(P('a b', { mode: 'any' }))).toBe('a OR b'))
  it('exclusions and one site', () => expect(engineQuery(P('x', { exclude: ['y', 'z w'] }), { sites: ['t.me'] })).toBe('x -y -"z w" site:t.me'))
  it('several sites grouped with OR', () => expect(engineQuery(P('x'), { sites: ['x.com', 'twitter.com'] })).toBe('x (site:x.com OR site:twitter.com)'))
  it('file types', () => expect(engineQuery(P('x'), { filetypes: ['pdf'] })).toBe('x filetype:pdf'))
  it('plain query for APIs', () => { expect(plainQuery(P('a "b"', { mode: 'exact' }))).toBe('"a b"'); expect(plainQuery(P('a "b"'))).toBe('a b') })
})

describe('country and language for DuckDuckGo', () => {
  it('Saudi Arabia Arabic', () => expect(ddgRegion('SA', 'ar')).toBe('xa-ar'))
  it('Germany', () => expect(ddgRegion('DE', 'de')).toBe('de-de'))
  it('country with no DuckDuckGo region falls back to the language', () => expect(ddgRegion('EG', 'ar')).toBe('xa-ar'))
  it('nothing chosen = whole world', () => expect(ddgRegion('', '')).toBe('wt-wt'))
})

describe('matching and duplicates', () => {
  it('Arabic normalisation (alef, ya, ta marbuta, tashkeel)', () => expect(norm('إِدارةُ الأعمالِ')).toBe(norm('اداره الاعمال')))
  it('exact / all / some / none', () => {
    const p = P('برامج محاسبة')
    expect(matchLevel({ title: 'أفضل برامج محاسبة مجانية', snippet: '', url: 'https://a.com' }, p)).toBe('exact')
    expect(matchLevel({ title: 'محاسبة: أفضل برامج', snippet: '', url: 'https://a.com' }, p)).toBe('all')
    expect(matchLevel({ title: 'برامج تصميم', snippet: '', url: 'https://a.com' }, p)).toBe('some')
    expect(matchLevel({ title: 'Hello', snippet: '', url: 'https://a.com' }, p)).toBe('none')
  })
  it('canonical urls drop tracking, www, http and trailing slash', () => {
    expect(canonicalUrl('http://www.Example.com/page/?utm_source=x&b=2&a=1&fbclid=9#top')).toBe(canonicalUrl('https://example.com/page?a=1&b=2'))
    expect(canonicalUrl('https://example.com/')).toBe('https://example.com')
    expect(canonicalUrl('https://example.com/a')).not.toBe(canonicalUrl('https://example.com/b'))
  })
  it('merges the same page from two sources, ranks it higher, removes excluded words', () => {
    const p = P('cats', { exclude: ['dogs'] })
    const items = merge([
      { id: 'bing', results: [{ url: 'https://a.com/x?utm_source=b', title: 'cats a', snippet: 's', provider: 'bing' }, { url: 'https://c.com', title: 'cats and dogs', snippet: '', provider: 'bing' }] },
      { id: 'duckduckgo', results: [{ url: 'https://b.com', title: 'cats b', snippet: '', provider: 'duckduckgo' }, { url: 'http://www.a.com/x', title: 'cats a', snippet: 'longer snippet', provider: 'duckduckgo' }] },
    ], p)
    expect(items.map((i) => i.url)).toEqual(['https://a.com/x?utm_source=b', 'https://b.com'])
    expect(items[0].sources).toEqual(['bing', 'duckduckgo'])
    expect(items[0].snippet).toBe('longer snippet')
  })
  it('merging can be switched off', () => {
    const items = merge([{ id: 'a', results: [{ url: 'https://x.com', title: 't', snippet: '', provider: 'a' }] }, { id: 'b', results: [{ url: 'https://x.com', title: 't', snippet: '', provider: 'b' }] }], P('t'), false)
    expect(items.length).toBe(2)
  })
})

describe('reading engine pages (structure as maintained in SearXNG)', () => {
  it('DuckDuckGo', () => {
    const r = parseDuckDuckGo(`<div id="links"><div class="result results_links web-result"><h2 class="result__title"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&rut=x">Example A</a></h2><a class="result__snippet" href="#">First <b>snippet</b></a></div>
      <div class="result result--ad web-result"><h2><a href="https://ad.com">Ad</a></h2></div>
      <div class="result web-result"><h2><a href="https://b.org/">B</a></h2></div></div>`)
    expect(r).toEqual([{ url: 'https://example.com/a', title: 'Example A', snippet: 'First snippet', provider: 'duckduckgo' }, { url: 'https://b.org/', title: 'B', snippet: '', provider: 'duckduckgo' }])
  })
  it('DuckDuckGo check page is reported as blocked', () => expect(() => parseDuckDuckGo('<form id="challenge-form"></form>')).toThrow(ProviderError))
  it('Bing with its encoded redirect links', () => {
    const enc = 'a1' + btoa('https://example.com/ar?x=1').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const r = parseBing(`<ol id="b_results"><li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&&p=1&u=${enc}&ntb=1">عنوان</a></h2><div class="b_caption"><p><span class="algoSlug_icon">ICON</span>وصف النتيجة</p></div></li>
      <li class="b_ad"><h2><a href="https://ad">x</a></h2></li></ol>`)
    expect(r).toEqual([{ url: 'https://example.com/ar?x=1', title: 'عنوان', snippet: 'وصف النتيجة', provider: 'bing' }])
  })
  it('Google cards and the "sorry" check page', () => {
    const r = parseGoogle(`<div class="zMzFAb"><a class="fuLhoc" href="/url?q=https://example.com/g&sa=U"><span class="CVA68e">Google result</span></a><span class="FrIlee"><span class="fYyStc">Snippet here</span></span></div>`, 'https://www.google.com/search?q=x')
    expect(r).toEqual([{ url: 'https://example.com/g', title: 'Google result', snippet: 'Snippet here', provider: 'google' }])
    expect(() => parseGoogle('<html>', 'https://www.google.com/sorry/index')).toThrow(ProviderError)
  })
  it('Yahoo removes its tracking redirect', () => {
    const r = parseYahoo(`<div class="algo algo-sr"><div class="compTitle"><a href="https://r.search.yahoo.com/_ylt=A/RV=2/RE=1/RO=10/RU=https%3a%2f%2fexample.com%2fy/RK=2/RS=abc-" aria-label="Yahoo result"><h3>Yahoo result</h3></a></div><div class="compText"><p>Yahoo snippet</p></div></div>`)
    expect(r).toEqual([{ url: 'https://example.com/y', title: 'Yahoo result', snippet: 'Yahoo snippet', provider: 'yahoo' }])
  })
  it('YouTube embedded data', () => {
    const data = { contents: { twoColumnSearchResultsRenderer: { primaryContents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [
      { videoRenderer: { videoId: 'abc123', title: { runs: [{ text: 'فيديو' }] }, ownerText: { runs: [{ text: 'قناة' }] }, viewCountText: { simpleText: '10 views' }, lengthText: { simpleText: '3:10' }, thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/a.jpg' }] } } },
      { adSlotRenderer: {} }] } }] } } } } }
    const r = parseYouTube(`<script>var ytInitialData = ${JSON.stringify(data)};</script>`)
    expect(r).toEqual([{ url: 'https://www.youtube.com/watch?v=abc123', title: 'فيديو', snippet: '10 views · 3:10', provider: 'youtube', author: 'قناة', thumbnail: 'https://i.ytimg.com/a.jpg' }])
  })
  it('arXiv feed', () => {
    const r = parseArxiv(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/1234.5678v1</id><published>2025-01-02T00:00:00Z</published><title>A  Paper</title><summary>About it</summary><author><name>Ann</name></author></entry></feed>`)
    expect(r[0]).toMatchObject({ url: 'http://arxiv.org/abs/1234.5678v1', title: 'A Paper', date: '2025-01-02', author: 'Ann' })
  })
})

describe('running a search', () => {
  const fake = (id: string, f: () => Promise<{ url: string; title: string; snippet: string; provider: string }[]>, reach: 'any' | 'native' = 'any'): Provider =>
    ({ id, name: id, group: 'web', reach, caps: { paging: true }, search: f })
  it('one failing source does not stop the others, every state is reported', async () => {
    const { PROVIDERS } = await import('../engine')
    const saved = PROVIDERS.splice(0, PROVIDERS.length,
      fake('good', async () => [{ url: 'https://g.com', title: 'g', snippet: '', provider: 'good' }]),
      fake('blocked', async () => { throw new ProviderError('blocked', 'nope') }),
      fake('boom', async () => { throw new Error('crash') }),
      fake('empty', async () => []),
      fake('native', async () => [], 'native'))
    let last: RunState | null = null
    await runSearch(P('g'), 1, (s) => { last = s }, new AbortController().signal)
    PROVIDERS.splice(0, PROVIDERS.length, ...saved)
    const st = Object.fromEntries(last!.statuses.map((s) => [s.id, s.state]))
    expect(st).toEqual({ good: 'ok', blocked: 'blocked', boom: 'error', empty: 'empty', native: 'needs_app' })
    expect(last!.items.map((i) => i.url)).toEqual(['https://g.com'])
    expect(last!.done).toBe(true)
  })
})

describe('one request at a time per site', () => {
  it('runs in order with a gap and survives a failure', async () => {
    const { lane } = await import('../core')
    const log: string[] = []
    const t0 = Date.now()
    const a = lane('x', 50, async () => { log.push('a'); throw new Error('fail') }).catch(() => log.push('a-failed'))
    const b = lane('x', 50, async () => { log.push('b'); return 1 })
    await Promise.all([a, b])
    expect(log).toEqual(['a', 'a-failed', 'b'])
    expect(Date.now() - t0).toBeGreaterThanOrEqual(45)
  })
})

describe('fixes from the phone test', () => {
  it('a normal Bing page that carries check scripts is not called a refusal', async () => {
    const { parseBing } = await import('../providers/web')
    const r = parseBing('<script src="/challenge/verify.js"></script><ol id="b_results"><li class="b_algo"><h2><a href="https://t.me/x">T</a></h2><p>s</p></li></ol>')
    expect(r.length).toBe(1)
    expect(() => parseBing('<div id="b_captcha"></div>')).toThrow()
  })
  it('DuckDuckGo lite page', async () => {
    const { parseDdgLite } = await import('../providers/web')
    const r = parseDdgLite('<table><tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.com">A</a></td></tr><tr><td class="result-snippet">sa</td></tr></table>')
    expect(r).toEqual([{ url: 'https://a.com', title: 'A', snippet: 'sa', provider: 'duckduckgo' }])
    expect(() => parseDdgLite('Unfortunately, bots use DuckDuckGo too')).toThrow()
  })
  it('social results are kept only when they are really on that site', async () => {
    const { onSites } = await import('../providers/web')
    expect(onSites('https://www.linkedin.com/in/x', ['linkedin.com'])).toBe(true)
    expect(onSites('https://youtube.com/channel/x', ['linkedin.com'])).toBe(false)
    expect(onSites('https://evil-linkedin.com', ['linkedin.com'])).toBe(false)
  })
})

describe('fixes from the second phone test', () => {
  it('Google coded links are kept with the visible address', async () => {
    const { parseGoogle } = await import('../providers/web')
    const card = (href: string, site: string) => `<div class="zMzFAb"><a class="fuLhoc ZWRArf" href="${href}"><span class="CVA68e">T ${site}</span> <span class="dXDvrc"><span class="fYyStc">${site}</span></span></a><span class="FrIlee"><span class="fYyStc">snip</span></span></div>`
    const r = parseGoogle(card('/url?opi=1&q=CAESVQHEIk&sa=U', 'www.wikipedia.org') + card('/url?q=https://en.wikipedia.org/wiki/X&sa=U', 'en.wikipedia.org'), 'https://www.google.com/search')
    expect(r.length).toBe(2)
    expect(r[0].url.startsWith('https://www.google.com/url?')).toBe(true)
    expect(r[0].site).toBe('www.wikipedia.org')
    expect(r[1].url).toBe('https://en.wikipedia.org/wiki/X')
  })
  it('social search moves to the next engine when one refuses or ignores site:', async () => {
    const { firstWorking, onSites } = await import('../providers/web')
    const { ProviderError } = await import('../core')
    const keep = (rs: any[]) => rs.filter((x) => onSites(x.site ? 'https://' + x.site : x.url, ['t.me']))
    const r = await firstWorking([
      async () => [{ url: 'https://youtube.com/a', title: 'a', snippet: '', provider: 'bing' }],
      async () => { throw new ProviderError('blocked', 'no') },
      async () => [{ url: 'https://www.google.com/url?q=x', site: 't.me', title: 'b', snippet: '', provider: 'google' }],
    ], keep)
    expect(r.length).toBe(1)
    await expect(firstWorking([async () => { throw new ProviderError('blocked', 'x') }], keep)).rejects.toThrow()
    expect(await firstWorking([async () => []], keep)).toEqual([])
  })
})
