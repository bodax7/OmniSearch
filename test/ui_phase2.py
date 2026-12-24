# Phase 2 UI test in a real browser. The network answers of three official sources are simulated
# (this sandbox has no internet); everything after the network — reading, merging, ranking, UI — is real.
import asyncio, json, urllib.parse
from playwright.async_api import async_playwright
URL = 'http://localhost:8790/index.html'
res = []
def chk(n, c): res.append(c); print(('PASS ' if c else 'FAIL ') + n)
WIKI = {'query': {'search': [{'title': 'محاسبة', 'snippet': 'علم <span class="searchmatch">المحاسبة</span> هو', 'timestamp': '2026-01-01T00:00:00Z'}, {'title': 'برنامج محاسبة', 'snippet': 'برامج محاسبة مجانية', 'timestamp': '2025-05-01T00:00:00Z'}]}}
GH = {'items': [{'html_url': 'https://github.com/a/ledger', 'full_name': 'a/ledger', 'description': 'برامج محاسبة مجانية open source', 'pushed_at': '2026-11-01T00:00:00Z', 'stargazers_count': 50, 'language': 'Python'}]}
HN = {'hits': [{'objectID': '1', 'title': 'Free accounting software', 'url': 'https://ar.wikipedia.org/wiki/%D9%85%D8%AD%D8%A7%D8%B3%D8%A8%D8%A9?utm_source=hn', 'points': 10, 'created_at': '2026-02-02T00:00:00Z', 'author': 'z'}]}
async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(channel='chrome', args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': 390, 'height': 844})
    seen = []
    async def route(r):
      u = r.request.url; seen.append(u)
      if 'ar.wikipedia.org/w/api.php' in u: return await r.fulfill(json=WIKI, headers={'Access-Control-Allow-Origin': '*'})
      if 'en.wikipedia.org/w/api.php' in u: return await r.fulfill(json={'query': {'search': []}}, headers={'Access-Control-Allow-Origin': '*'})
      if 'api.github.com/search' in u: return await r.fulfill(json=GH, headers={'Access-Control-Allow-Origin': '*'})
      if 'hn.algolia.com' in u: return await r.fulfill(json=HN, headers={'Access-Control-Allow-Origin': '*'})
      if 'api.stackexchange.com' in u: return await r.fulfill(status=429, body='{}', headers={'Access-Control-Allow-Origin': '*'})
      if u.startswith('http://localhost'): return await r.continue_()
      return await r.abort()
    await ctx.route('**/*', route)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    ev = pg.evaluate
    await pg.goto(URL); await pg.wait_for_timeout(500)
    await pg.fill('#q', 'برامج محاسبة مجانية'); await pg.press('#q', 'Enter')
    await pg.wait_for_selector('#results li', timeout=15000); await pg.wait_for_timeout(2500)
    st = await ev("Object.fromEntries([...document.querySelectorAll('#status-panel li')].map(l=>[l.dataset.provider,l.dataset.state]))")
    print('   states', st)
    chk('engines marked Android-only in browser', st.get('duckduckgo') == 'needs_app' and st.get('telegram') == 'needs_app' and st.get('youtube') == 'needs_app')
    chk('official sources searched for real', st.get('wikipedia') == 'ok' and st.get('github') == 'ok' and st.get('hackernews') == 'ok')
    chk('refusal reported, not hidden', st.get('stackoverflow') == 'rate_limited')
    chk('failed connection reported', st.get('openalex') == 'error' and st.get('archive') == 'error')
    items = await ev("[...document.querySelectorAll('#results > li')].map(l=>({t:l.querySelector('a').textContent, s:l.dataset.sources}))")
    print('   items', items)
    chk('real results only (from the simulated answers), no samples', len(items) == 3)
    chk('duplicate from two sources merged into one', any(i['s'] == 'wikipedia,hackernews' for i in items))
    chk('wikipedia query sent in Arabic + English wiki', any('ar.wikipedia.org' in u for u in seen) and any('en.wikipedia.org' in u for u in seen))
    chk('exact-text item ranked first', 'محاسبة' in items[0]['t'] or 'ledger' in items[0]['t'])
    # tabs
    await pg.click('role=tab >> text=GitHub'); await pg.wait_for_timeout(200)
    chk('provider tab filters', await pg.locator('#results > li').count() == 1)
    await pg.click('role=tab >> text=الكل'); await pg.wait_for_timeout(200)
    # exact only, search within, hide, favorite, copy
    await pg.check('#res-exact'); await pg.wait_for_timeout(200); n_exact = await pg.locator('#results > li').count(); await pg.uncheck('#res-exact')
    chk('exact-only filter', 0 < n_exact < 3)
    await pg.fill('#res-filter', 'ledger'); await pg.wait_for_timeout(200); chk('search within results', await pg.locator('#results > li').count() == 1); await pg.fill('#res-filter', '')
    await pg.locator('#results > li').first.locator('text=إخفاء').click(); await pg.wait_for_timeout(200)
    chk('hide result', await pg.locator('#results > li').count() == 2)
    await pg.locator('#results > li').first.locator('text=للمفضلة').click(); await pg.wait_for_timeout(300)
    fav = await ev("JSON.parse(localStorage.getItem('omni.local.v1')).favorites")
    chk('add to favorites', len(fav) == 1 and fav[0]['url'].startswith('https://'))
    # exact mode sends quotes to sources
    await pg.goto(URL + '#/'); await pg.wait_for_timeout(300); seen.clear()
    await pg.fill('#q', 'برامج محاسبة'); await pg.click('text=النص بالظبط'); await pg.click('button[aria-expanded]'); await pg.select_option('#f-date', 'month'); await pg.press('#q', 'Enter')
    await pg.wait_for_timeout(2500)
    gh = [urllib.parse.unquote(u) for u in seen if 'api.github.com' in u]
    chk('exact quotes + date filter reach the source', gh and '"برامج محاسبة"' in gh[0] and 'pushed:>' in gh[0])
    # sources page: toggle and test
    await pg.goto(URL + '#/sources'); await pg.wait_for_timeout(400)
    await pg.locator('[data-source=github] label').click(); await pg.wait_for_timeout(100)
    chk('source switched off is saved', 'github' in await ev("localStorage.getItem('omni.sources.v1')"))
    await pg.goto(URL + '#/'); await pg.fill('#q', 'test'); await pg.press('#q', 'Enter'); await pg.wait_for_timeout(1500)
    chk('switched-off source not searched', await pg.locator('#status-panel li[data-provider=github]').count() == 0)
    await pg.goto(URL + '#/sources'); await pg.wait_for_timeout(300); await pg.locator('[data-source=github] label').click()
    await pg.click('#test-sources'); await pg.wait_for_timeout(4000)
    t = await ev("Object.fromEntries([...document.querySelectorAll('[data-source]')].map(l=>[l.dataset.source,l.dataset.test]))")
    print('   test', t)
    chk('source test reports every source', all(t.values()) and t['github'] == 'ok' and t['duckduckgo'] == 'needs_app')
    await pg.screenshot(path='/tmp/omni_sources.png', full_page=True)
    await pg.goto(URL + '#/'); await pg.fill('#q', 'برامج محاسبة مجانية'); await pg.press('#q', 'Enter'); await pg.wait_for_timeout(2500)
    await pg.screenshot(path='/tmp/omni_results2.png', full_page=True)
    w = await ev('document.documentElement.scrollWidth'); chk('results fit phone width', w <= 391)
    chk('no page errors ' + str(errs[:2]), not errs)
    print('TOTAL', sum(res), '/', len(res)); await b.close()
asyncio.run(main())
