import asyncio, json, sys
from playwright.async_api import async_playwright
URL = 'http://localhost:8790/index.html'
res = []
def chk(n, c): res.append(c); print(('PASS ' if c else 'FAIL ') + n)
async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch(channel='chrome', args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'fonts.g' not in m.text else None)
    ev = pg.evaluate
    await pg.goto(URL); await pg.wait_for_timeout(800)
    chk('Arabic RTL by default', await ev('document.documentElement.dir') == 'rtl' and 'OmniSearch' in await pg.inner_text('body'))
    await pg.screenshot(path='/tmp/omni_home.png')
    # search with filters
    await pg.fill('#q', 'برامج محاسبة مجانية')
    await pg.click('text=النص بالظبط')
    await pg.click('button[aria-expanded]')
    await pg.select_option('#f-country', 'EG'); await pg.select_option('#f-lang', 'ar'); await pg.select_option('#f-date', 'year')
    await pg.press('#q', 'Enter'); await pg.wait_for_timeout(400)
    h = await ev('location.hash'); body = await pg.inner_text('main')
    chk('results page reached with params', h.startswith('#/results') and 'مصر' in body and 'آخر سنة' in body and 'النص بالظبط' in body)
    chk('real search runs (status panel), no sample results', await pg.locator('#status-panel').count() == 1)
    await pg.screenshot(path='/tmp/omni_results.png', full_page=True)
    # save search with folder, tags, favorite
    await pg.click('text=احفظ البحث'); await pg.fill('#s-name', 'محاسبة مصر'); await pg.fill('#s-tags', 'شغل، محاسبة')
    await pg.fill('#s-newfolder', 'مشاريع'); await pg.check('#s-fav'); await pg.click('role=dialog >> button:text-is("حفظ")'); await pg.wait_for_timeout(300)
    db = await ev("JSON.parse(localStorage.getItem('omni.local.v1'))")
    s = db['saved'][0] if db['saved'] else {}
    chk('saved with all params', s.get('name') == 'محاسبة مصر' and s['params']['mode'] == 'exact' and s['params']['countries'] == ['EG'] and s['params']['languages'] == ['ar'] and s['params']['date'] == 'year' and s['tags'] == ['شغل', 'محاسبة'] and s['favorite'] and s['folder_id'] == db['folders'][0]['id'])
    chk('history recorded', len(db['history']) == 1 and db['history'][0]['params']['q'] == 'برامج محاسبة مجانية')
    # private search not recorded
    await pg.goto(URL + '#/'); await pg.wait_for_timeout(300)
    await pg.fill('#q', 'سر'); await pg.check('#f-private'); await pg.press('#q', 'Enter'); await pg.wait_for_timeout(300)
    db = await ev("JSON.parse(localStorage.getItem('omni.local.v1'))")
    chk('private search not in history', len(db['history']) == 1 and 'private=1' in await ev('location.hash'))
    # home shows favorite search; run it again
    await pg.goto(URL + '#/'); await pg.wait_for_timeout(400)
    chk('home lists favorite search', '★ محاسبة مصر' in await pg.inner_text('main'))
    await pg.click('text=★ محاسبة مصر'); await pg.wait_for_timeout(300)
    chk('repeat from home keeps params', 'مصر' in await pg.inner_text('main') and (await ev("JSON.parse(localStorage.getItem('omni.local.v1'))"))['history'].__len__() == 2)
    # saved page: filter, edit, duplicate, delete, export
    await pg.goto(URL + '#/saved'); await pg.wait_for_timeout(400)
    await pg.fill('#saved-filter', 'محاسبة'); chk('filter finds it', 'محاسبة مصر' in await pg.inner_text('main'))
    await pg.fill('#saved-filter', 'xyz'); chk('filter hides it', 'محاسبة مصر' not in await pg.inner_text('main')); await pg.fill('#saved-filter', '')
    await pg.click('text=تعديل'); await pg.fill('#s-name', 'محاسبة مصر 2026'); await pg.click('role=dialog >> button:text-is("حفظ")'); await pg.wait_for_timeout(300)
    chk('edit saved', 'محاسبة مصر 2026' in await pg.inner_text('main'))
    await pg.click('text=نسخة'); await pg.wait_for_timeout(300)
    chk('duplicate', (await pg.locator('main li').count()) == 2)
    async with pg.expect_download() as dl: await pg.click('text=تصدير JSON')
    f = await dl.value; await f.save_as('/tmp/omni_saved.json'); chk('export saved JSON', len(json.load(open('/tmp/omni_saved.json'))) == 2)
    await pg.locator('main li').nth(1).locator('text=حذف').click(); await pg.click('role=dialog >> button:text-is("حذف")'); await pg.wait_for_timeout(300)
    chk('delete with confirm', (await pg.locator('main li').count()) == 1)
    await pg.select_option('#saved-folder', index=1); await pg.wait_for_timeout(200)
    chk('folder filter', (await pg.locator('main li').count()) == 1)
    # history page
    await pg.goto(URL + '#/history'); await pg.wait_for_timeout(300)
    n = await pg.locator('main li').count()
    await pg.locator('main li').first.locator('[aria-label="حذف"]').click(); await pg.wait_for_timeout(300)
    chk('delete one history item', await pg.locator('main li').count() == n - 1)
    await pg.click('text=امسح السجل كله'); await pg.click('role=dialog >> button:text-is("حذف")'); await pg.wait_for_timeout(300)
    chk('clear history', 'السجل فاضي' in await pg.inner_text('main'))
    # settings: defaults, language, theme, persistence
    await pg.goto(URL + '#/settings'); await pg.wait_for_timeout(300)
    await pg.select_option('#set-country', 'SA'); await pg.select_option('#set-mode', 'all'); await pg.select_option('#set-theme', 'dark')
    chk('dark theme applied', await ev("document.documentElement.classList.contains('dark')"))
    await pg.goto(URL + '#/'); await pg.wait_for_timeout(300); await pg.click('button[aria-expanded]')
    chk('defaults used in new search', await pg.input_value('#f-country') == 'SA' and await pg.get_attribute('text=كل الكلمات', 'aria-checked') == 'true')
    await pg.goto(URL + '#/settings'); await pg.wait_for_timeout(300); await pg.select_option('#set-lang', 'en'); await pg.wait_for_timeout(300)
    chk('English + LTR', await ev('document.documentElement.dir') == 'ltr' and 'Settings' in await pg.inner_text('main'))
    await pg.reload(); await pg.wait_for_timeout(500)
    chk('preferences survive reload', await ev('document.documentElement.dir') == 'ltr' and await ev("document.documentElement.classList.contains('dark')"))
    await pg.screenshot(path='/tmp/omni_settings_en_dark.png', full_page=True)
    await pg.select_option('#set-lang', 'ar'); await pg.select_option('#set-theme', 'light'); await pg.wait_for_timeout(200)
    # research page
    await pg.goto(URL + '#/research?q=' + 'تقرير'); await pg.wait_for_timeout(300)
    chk('research opens official Gemini', await pg.get_attribute('text=افتح Gemini Deep Research', 'href') == 'https://gemini.google.com/' and await pg.input_value('#research-q') == 'تقرير')
    # export all + wipe device data
    await pg.goto(URL + '#/settings'); await pg.wait_for_timeout(300)
    async with pg.expect_download() as dl: await pg.click('text=نزّل كل بياناتي')
    f = await dl.value; await f.save_as('/tmp/omni_all.json'); d = json.load(open('/tmp/omni_all.json'))
    chk('export all data', d['mode'] == 'local' and len(d['saved']) == 1)
    # narrow phone: nothing wider than the screen
    for route in ['#/', '#/results?p=' + '%7B%22q%22%3A%22x%22%2C%22mode%22%3A%22approx%22%2C%22exclude%22%3A%5B%5D%2C%22countries%22%3A%5B%5D%2C%22languages%22%3A%5B%5D%2C%22date%22%3A%22any%22%2C%22types%22%3A%5B%5D%2C%22providers%22%3A%5B%5D%7D', '#/saved', '#/history', '#/settings']:
      await pg.set_viewport_size({'width': 360, 'height': 780}); await pg.goto(URL + route); await pg.wait_for_timeout(300)
      w = await ev('document.documentElement.scrollWidth'); chk('fits 360px ' + route[:12], w <= 361)
    await pg.set_viewport_size({'width': 1280, 'height': 800}); await pg.goto(URL + '#/saved'); await pg.wait_for_timeout(300)
    chk('desktop sidebar', await pg.locator('aside').is_visible()); await pg.screenshot(path='/tmp/omni_desktop.png')
    chk('no page errors ' + str(errs[:3]), not errs)
    print('TOTAL', sum(res), '/', len(res)); await b.close()
asyncio.run(main())
