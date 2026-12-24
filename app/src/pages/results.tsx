import { useEffect, useMemo, useRef, useState } from 'react'
import { decodeParams, useAct, useApp } from '../context'
import { Layout, ParamsLine, SaveDialog, SearchForm } from '../components/ui'
import { isNative } from '../search/core'
import { providerById, runSearch, type Item, type RunState, type Status } from '../search/engine'
import type { Key } from '../i18n'

const stKey = (s: Status['state']) => ('st_' + s) as Key
const stColor: Record<string, string> = { ok: 'text-ok', empty: 'text-muted', running: 'text-brand', blocked: 'text-warn', rate_limited: 'text-warn', timeout: 'text-warn', error: 'text-bad', needs_app: 'text-muted', skipped: 'text-muted' }
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }

export function Results() {
  const { t, route, store, toast, bump } = useApp()
  const act = useAct()
  const raw = route.query.get('p')
  const p = useMemo(() => decodeParams(raw), [raw])
  const [run, setRun] = useState<RunState>({ items: [], statuses: [], done: true })
  const [pages, setPages] = useState<Item[][]>([])
  const [page, setPage] = useState(1)
  const [tab, setTab] = useState('all')
  const [exactOnly, setExactOnly] = useState(false)
  const [filter, setFilter] = useState('')
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [showHidden, setShowHidden] = useState(false)
  const [merge, setMerge] = useState(true)
  const [favUrls, setFavUrls] = useState<Set<string>>(new Set())
  const [saveOpen, setSaveOpen] = useState(false)
  const ctl = useRef<AbortController | null>(null)

  const start = (pg: number) => {
    if (!p) return
    ctl.current?.abort()
    const c = new AbortController(); ctl.current = c
    setPage(pg)
    runSearch(p, pg, (s) => { if (!c.signal.aborted || s.done) setRun(s) }, c.signal, { merge }).catch(() => {})
  }
  useEffect(() => { setPages([]); setHidden(new Set()); setTab('all'); start(1); return () => ctl.current?.abort() }, [p, merge]) // eslint-disable-line
  useEffect(() => { if (run.done && run.items.length) setPages((cur) => { const c = cur.slice(); c[page - 1] = run.items; return c }) }, [run, page])
  useEffect(() => { store.listFavorites().then((f) => setFavUrls(new Set(f.map((x) => x.url)))).catch(() => {}) }, [store])

  if (!p) return <Layout><p className="text-muted">{t('none_yet')}</p></Layout>
  // previous pages stay; the running page shows live
  const all: Item[] = []
  const seen = new Set<string>()
  for (const list of [...pages.slice(0, page - 1), run.items]) for (const it of list || []) if (!seen.has(it.key)) { seen.add(it.key); all.push(it) }
  const running = run.statuses.filter((s) => s.state === 'running').length
  const withResults = run.statuses.filter((s) => s.count > 0)
  const f = filter.trim().toLowerCase()
  const shown = all.filter((it) => (tab === 'all' || it.sources.includes(tab)) && (!exactOnly || it.match === 'exact') &&
    (!f || (it.title + ' ' + it.snippet + ' ' + it.url).toLowerCase().includes(f)) && (showHidden || !hidden.has(it.key)))
  const canMore = run.done && run.statuses.some((s) => s.state === 'ok' && providerById(s.id)?.caps.paging)

  const exportCsv = () => {
    const rows = [['title', 'url', 'sources', 'date', 'snippet'], ...shown.map((it) => [it.title, it.url, it.sources.join(' | '), it.date || '', it.snippet])]
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'omnisearch-results.csv'; a.click()
  }

  return (
    <Layout title={t('nav_results')}>
      <SearchForm initial={p} />
      <div className="flex flex-wrap items-center gap-2 my-3">
        <ParamsLine p={p} />
        {route.query.get('private') && <span className="chip text-xs">{t('incognito')}</span>}
        <button className="btn-ghost ms-auto" onClick={() => setSaveOpen(true)}>{t('save_search')}</button>
        <a className="btn-ghost" href={'#/research?q=' + encodeURIComponent(p.q)}>{t('nav_research')}</a>
      </div>
      {!isNative() && <p className="text-xs text-muted mb-3" id="browser-note">{t('browser_note')}</p>}

      <details className="card mb-3" open={!run.done} id="status-panel">
        <summary className="cursor-pointer font-medium flex items-center gap-2">
          {running ? `${t('searching_in')} ${run.statuses.length - running} ${t('of')} ${run.statuses.length}…` : `${t('sources_searched')}: ${withResults.length} / ${run.statuses.length}`}
          {running > 0 && <button className="btn-ghost !min-h-[32px] ms-auto text-sm" onClick={(e) => { e.preventDefault(); ctl.current?.abort() }}>{t('cancel_search')}</button>}
        </summary>
        <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 mt-3 text-sm">
          {run.statuses.map((s) => { const pr = providerById(s.id); return (
            <li key={s.id} className="flex items-center gap-2" data-provider={s.id} data-state={s.state}>
              <span className="font-medium">{pr?.name}</span>
              <span className={stColor[s.state]}>{s.state === 'ok' ? `${s.count} ${t('st_ok')}` : t(stKey(s.state))}</span>
              {pr?.via && <span className="text-xs text-muted">· {t('via')} {pr.via}</span>}
              {s.ms > 0 && <span className="text-xs text-muted ms-auto">{(s.ms / 1000).toFixed(1)}s</span>}
            </li>) })}
        </ul>
      </details>

      <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1" role="tablist">
        <button role="tab" aria-selected={tab === 'all'} className={`chip shrink-0 min-h-[36px] ${tab === 'all' ? 'bg-brand text-white border-brand' : 'bg-card'}`} onClick={() => setTab('all')}>{t('all_results')} {all.length}</button>
        {withResults.map((s) => (
          <button key={s.id} role="tab" aria-selected={tab === s.id} className={`chip shrink-0 min-h-[36px] ${tab === s.id ? 'bg-brand text-white border-brand' : 'bg-card'}`} onClick={() => setTab(s.id)}>
            {providerById(s.id)?.name} {all.filter((i) => i.sources.includes(s.id)).length}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 my-2 text-sm">
        <input id="res-filter" className="input !w-auto flex-1 !min-h-[40px]" placeholder={t('filter_results')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="flex items-center gap-1"><input id="res-exact" type="checkbox" className="w-5 h-5" checked={exactOnly} onChange={(e) => setExactOnly(e.target.checked)} />{t('exact_only')}</label>
        <label className="flex items-center gap-1"><input id="res-merge" type="checkbox" className="w-5 h-5" checked={merge} onChange={(e) => setMerge(e.target.checked)} />{t('merge_dupes')}</label>
        {hidden.size > 0 && <button className="text-brand" onClick={() => setShowHidden(!showHidden)}>{showHidden ? t('hide') : t('show_hidden')} ({hidden.size})</button>}
        {shown.length > 0 && <button className="btn-ghost !min-h-[36px]" onClick={exportCsv}>{t('export_csv')}</button>}
      </div>

      <ol className="space-y-3" id="results">
        {shown.map((it) => (
          <li key={it.key} className={`card ${hidden.has(it.key) ? 'opacity-50' : ''}`} data-sources={it.sources.join(',')}>
            <div className="text-xs text-muted flex flex-wrap gap-x-2 mb-1 break-all">
              <span>{it.site?.replace(/^www\./, '') || host(it.url)}</span>{it.date && <span>· {it.date}</span>}{it.author && <span>· {it.author}</span>}
            </div>
            <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-lg font-semibold text-brand leading-snug break-words">{it.title}</a>
            <div className="flex gap-3 mt-1">
              {it.thumbnail && <img src={it.thumbnail} alt="" loading="lazy" className="w-28 h-16 object-cover rounded-lg shrink-0" referrerPolicy="no-referrer" />}
              {it.snippet && <p className="text-sm break-words">{it.snippet}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
              {it.sources.map((s) => <span key={s} className="chip !py-0">{providerById(s)?.name}</span>)}
              {it.match === 'exact' && <span className="chip !py-0 text-ok border-ok/40">{t('match_exact')}</span>}
              {it.match === 'all' && <span className="chip !py-0">{t('match_all')}</span>}
              <span className="ms-auto flex gap-1">
                <button className="btn-ghost !min-h-[34px] !px-2" onClick={() => navigator.clipboard?.writeText(it.url).then(() => toast(t('copied')))}>{t('copy_url')}</button>
                <button className="btn-ghost !min-h-[34px] !px-2" disabled={favUrls.has(it.url)} onClick={() => act(async () => {
                  await store.addFavorite({ url: it.url, title: it.title, snippet: it.snippet, source: it.sources.map((s) => providerById(s)?.name).join(', '), note: '' })
                  setFavUrls(new Set([...favUrls, it.url])); bump()
                }, t('saved_ok'))}>{favUrls.has(it.url) ? t('in_fav') : t('add_fav')}</button>
                <button className="btn-ghost !min-h-[34px] !px-2" onClick={() => { const h = new Set(hidden); if (h.has(it.key)) h.delete(it.key); else h.add(it.key); setHidden(h) }}>{t('hide')}</button>
              </span>
            </div>
          </li>
        ))}
      </ol>
      {run.done && !all.length && <p className="text-center text-muted py-8" id="no-results">{t('no_results')}</p>}
      {canMore && <div className="text-center my-6"><button className="btn" id="more" onClick={() => start(page + 1)}>{t('load_more')}</button></div>}
      <SaveDialog open={saveOpen} onClose={() => setSaveOpen(false)} params={p} />
    </Layout>
  )
}
