import { useState } from 'react'
import { useApp } from '../context'
import { Layout } from '../components/ui'
import { BROWSER_UA, GROUPS, isNative, lastAnswer, ProviderError, type Provider } from '../search/core'
import { InAppBrowser, DefaultWebViewOptions } from '@capacitor/inappbrowser'
import { PROVIDERS, disabledSources, setDisabledSources } from '../search/engine'
import { emptyParams } from '../lib/types'
import type { Key } from '../i18n'

interface Test { state: string; count: number; ms: number; message?: string; at: string }
const TKEY = 'omni.sourcetest.v1'
// Pages where a person can pass a site's own check.
const VERIFY: Record<string, string> = {
  duckduckgo: 'https://html.duckduckgo.com/html/?q=wikipedia', bing: 'https://www.bing.com/search?q=wikipedia',
  google: 'https://www.google.com/search?q=wikipedia', yahoo: 'https://search.yahoo.com/search?p=wikipedia', reddit: 'https://www.reddit.com/search/?q=wikipedia',
}
const loadTests = (): Record<string, Test> => { try { return JSON.parse(localStorage.getItem(TKEY) || '{}') } catch { return {} } }

export function Sources() {
  const { t, prefs, toast } = useApp()
  const [off, setOff] = useState<Set<string>>(new Set(disabledSources()))
  const [tests, setTests] = useState<Record<string, Test>>(loadTests)
  const [busy, setBusy] = useState(false)
  const toggle = (id: string) => { const n = new Set(off); if (n.has(id)) n.delete(id); else n.add(id); setOff(n); setDisabledSources([...n]) }

  const testOne = async (p: Provider): Promise<Test> => {
    const params = { ...emptyParams(prefs, 'wikipedia'), countries: [], languages: [], date: 'any' as const }
    const t0 = Date.now()
    if (p.reach === 'native' && !isNative()) return { state: 'needs_app', count: 0, ms: 0, at: new Date().toISOString() }
    try {
      const r = await p.search({ params, page: 1, signal: new AbortController().signal })
      return { state: r.length ? 'ok' : 'empty', count: r.length, ms: Date.now() - t0, at: new Date().toISOString() }
    } catch (e) {
      return { state: e instanceof ProviderError ? e.state : 'error', count: 0, ms: Date.now() - t0, message: e instanceof Error ? e.message : String(e), at: new Date().toISOString() }
    }
  }

  // The person solves the site's own check inside the app; its cookies are shared with the app's requests, then we try again.
  const verify = async (p: Provider) => {
    const url = VERIFY[p.id]
    if (!url) return
    toast(t('verify_hint'))
    const done = new Promise<void>((res) => { InAppBrowser.addListener('browserClosed', () => res()).catch(() => res()) })
    try { await InAppBrowser.openInWebView({ url, options: { ...DefaultWebViewOptions, customWebViewUserAgent: BROWSER_UA } }) } catch { toast(t('error'), true); return }
    await done
    try { InAppBrowser.removeAllListeners() } catch { /* fine */ }
    setBusy(true)
    const r = await testOne(p)
    const next = { ...loadTests(), [p.id]: r }
    setTests(next); try { localStorage.setItem(TKEY, JSON.stringify(next)) } catch { /* fine */ }
    setBusy(false)
    toast(r.state === 'ok' ? t('verify_ok') : t('verify_still'), r.state !== 'ok')
  }

  // Real test: a common search on every source, one by one is too slow, so a few at a time.
  const testAll = async () => {
    setBusy(true)
    const res: Record<string, Test> = { ...tests }
    const queue = PROVIDERS.slice()
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) { res[p.id] = await testOne(p); setTests({ ...res }) }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    try { localStorage.setItem(TKEY, JSON.stringify(res)) } catch { /* fine */ }
    setBusy(false)
  }

  // A report to paste back to the developer: state of every source and what the failing sites actually sent.
  const copyReport = () => {
    const rows = PROVIDERS.map((p) => { const ts = tests[p.id]; const a = lastAnswer.get(p.id)
      return { id: p.id, state: ts?.state, count: ts?.count, ms: ts?.ms, message: ts?.message, ...(ts && a && (ts.state !== 'ok' || ts.count < 5) ? { http: a.status, url: a.url.slice(0, 120), sample: a.sample, ...(['google', 'bing', 'duckduckgo'].includes(p.id) ? { raw: a.raw } : {}) } : {}) } })
    navigator.clipboard?.writeText(JSON.stringify({ app: '0.3.0', at: new Date().toISOString(), rows }, null, 1)).then(() => toast(t('copied'))).catch(() => toast(t('error'), true))
  }
  return (
    <Layout title={t('sources_title')}>
      <h1 className="text-2xl font-bold mb-1">{t('sources_title')}</h1>
      <p className="text-muted mb-4">{t('sources_hint')}</p>
      {!isNative() && <p className="text-xs text-muted mb-3">{t('browser_note')}</p>}
      <div className="flex flex-wrap gap-2 mb-5">
        <button className="btn" id="test-sources" disabled={busy} onClick={testAll}>{busy ? t('testing') : t('test_sources')}</button>
        {Object.keys(tests).length > 0 && !busy && <button className="btn-ghost" id="copy-report" onClick={copyReport}>{t('copy_report')}</button>}
      </div>
      {GROUPS.filter((g) => PROVIDERS.some((p) => p.group === g)).map((g) => (
        <section key={g} className="mb-5">
          <h2 className="font-semibold mb-2">{t(('group_' + g) as Key)}</h2>
          <ul className="card divide-y divide-line !p-0">
            {PROVIDERS.filter((p) => p.group === g).map((p) => { const ts = tests[p.id]; return (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3" data-source={p.id} data-test={ts?.state || ''}>
                <div className="flex-1 min-w-0">
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-muted">{t(p.reach === 'native' ? 'reach_native' : 'reach_any')}{p.via ? ` · ${t('via')} ${p.via}` : ''}</div>
                  {ts && <div className={`text-xs ${ts.state === 'ok' ? 'text-ok' : ts.state === 'needs_app' || ts.state === 'empty' ? 'text-muted' : 'text-bad'}`}>
                    {t('last_test')}: {ts.state === 'ok' ? `${ts.count} ${t('st_ok')}` : t(('st_' + ts.state) as Key)}{ts.ms ? ` · ${(ts.ms / 1000).toFixed(1)}s` : ''}{ts.message && ts.state !== 'needs_app' ? ` · ${ts.message}` : ''}</div>}
                  {ts && (ts.state === 'blocked' || ts.state === 'rate_limited') && VERIFY[p.id] && isNative() && !busy &&
                    <button className="btn-ghost !min-h-[34px] !px-3 mt-1 text-sm" data-verify={p.id} onClick={() => verify(p)}>{t('verify')}</button>}
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" className="sr-only peer" checked={!off.has(p.id)} onChange={() => toggle(p.id)} aria-label={p.name} id={'src-' + p.id} />
                  <span className="w-12 h-7 rounded-full bg-line peer-checked:bg-brand transition relative after:absolute after:top-1 after:start-1 after:w-5 after:h-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5 rtl:peer-checked:after:-translate-x-5" />
                </label>
              </li>) })}
          </ul>
        </section>
      ))}
    </Layout>
  )
}
