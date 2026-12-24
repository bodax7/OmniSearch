import { useState } from 'react'
import { useApp } from '../context'
import { Layout } from '../components/ui'
import { isNative, lastAnswer, ProviderError, type Group } from '../search/core'
import { PROVIDERS, disabledSources, setDisabledSources } from '../search/engine'
import { emptyParams } from '../lib/types'
import type { Key } from '../i18n'

interface Test { state: string; count: number; ms: number; message?: string; at: string }
const TKEY = 'omni.sourcetest.v1'
const loadTests = (): Record<string, Test> => { try { return JSON.parse(localStorage.getItem(TKEY) || '{}') } catch { return {} } }

export function Sources() {
  const { t, prefs, toast } = useApp()
  const [off, setOff] = useState<Set<string>>(new Set(disabledSources()))
  const [tests, setTests] = useState<Record<string, Test>>(loadTests)
  const [busy, setBusy] = useState(false)
  const toggle = (id: string) => { const n = new Set(off); if (n.has(id)) n.delete(id); else n.add(id); setOff(n); setDisabledSources([...n]) }

  // Real test: a common search on every source, one by one is too slow, so a few at a time.
  const testAll = async () => {
    setBusy(true)
    const params = { ...emptyParams(prefs, 'wikipedia'), countries: [], languages: [], date: 'any' as const }
    const res: Record<string, Test> = { ...tests }
    const queue = PROVIDERS.slice()
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const t0 = Date.now()
        if (p.reach === 'native' && !isNative()) { res[p.id] = { state: 'needs_app', count: 0, ms: 0, at: new Date().toISOString() }; continue }
        try {
          const r = await p.search({ params, page: 1, signal: new AbortController().signal })
          res[p.id] = { state: r.length ? 'ok' : 'empty', count: r.length, ms: Date.now() - t0, at: new Date().toISOString() }
        } catch (e) {
          res[p.id] = { state: e instanceof ProviderError ? e.state : 'error', count: 0, ms: Date.now() - t0, message: e instanceof Error ? e.message : String(e), at: new Date().toISOString() }
        }
        setTests({ ...res })
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    try { localStorage.setItem(TKEY, JSON.stringify(res)) } catch { /* fine */ }
    setBusy(false)
  }

  // A report to paste back to the developer: state of every source and what the failing sites actually sent.
  const copyReport = () => {
    const rows = PROVIDERS.map((p) => { const ts = tests[p.id]; const a = lastAnswer.get(p.id)
      return { id: p.id, state: ts?.state, count: ts?.count, ms: ts?.ms, message: ts?.message, ...(ts && a && (ts.state !== 'ok' || ts.count < 5) ? { http: a.status, url: a.url.slice(0, 120), sample: a.sample, ...(['google', 'bing', 'duckduckgo'].includes(p.id) ? { raw: a.raw } : {}) } : {}) } })
    navigator.clipboard?.writeText(JSON.stringify({ app: '0.2.2', at: new Date().toISOString(), rows }, null, 1)).then(() => toast(t('copied'))).catch(() => toast(t('error'), true))
  }
  const groups: Group[] = ['web', 'social', 'video', 'knowledge', 'science', 'code', 'archive']
  return (
    <Layout title={t('sources_title')}>
      <h1 className="text-2xl font-bold mb-1">{t('sources_title')}</h1>
      <p className="text-muted mb-4">{t('sources_hint')}</p>
      {!isNative() && <p className="text-xs text-muted mb-3">{t('browser_note')}</p>}
      <div className="flex flex-wrap gap-2 mb-5">
        <button className="btn" id="test-sources" disabled={busy} onClick={testAll}>{busy ? t('testing') : t('test_sources')}</button>
        {Object.keys(tests).length > 0 && !busy && <button className="btn-ghost" id="copy-report" onClick={copyReport}>{t('copy_report')}</button>}
      </div>
      {groups.map((g) => (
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
