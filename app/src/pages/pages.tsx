import { useEffect, useMemo, useState } from 'react'
import { download, useAct, useApp } from '../context'
import { Confirm, Empty, Layout, ParamsLine, SaveDialog, SearchForm } from '../components/ui'
import { emptyParams, type FavoriteResult, type Folder, type HistoryItem, type SavedSearch } from '../lib/types'
import { clearSnapshots, deleteSnapshot, listSnapshots, paramsKey, searchSnapshots, type Snapshot } from '../lib/snapshots'
import { encodeParams } from '../context'
import { openInside, openOutside } from '../lib/links'
import { providerById } from '../search/engine'

function useLoad<T>(f: () => Promise<T>, init: T, deps: unknown[]) {
  const [v, setV] = useState<T>(init)
  const [err, setErr] = useState('')
  const { refreshKey } = useApp()
  useEffect(() => { let on = true; f().then((x) => on && (setV(x), setErr(''))).catch((e) => on && setErr(String(e?.message || e))); return () => { on = false } }, [...deps, refreshKey]) // eslint-disable-line
  return [v, err] as const
}

// ------------------------------------------------------------------ home
export function Home() {
  const { t, prefs, store, runSearch } = useApp()
  const [saved] = useLoad(() => store.listSaved(), [] as SavedSearch[], [store])
  const initial = useMemo(() => emptyParams(prefs), [prefs])
  const favs = saved.filter((s) => s.favorite)
  return (
    <Layout>
      <section className="pt-6 md:pt-14 pb-8">
        <div className="flex items-center gap-3 mb-2"><img src="./icon.svg" alt="" className="w-12 h-12" /><h1 className="text-4xl font-bold leading-tight">{t('appName')}</h1></div>
        <p className="text-muted mb-6">{t('tagline')}</p>
        <SearchForm initial={initial} big />
      </section>
      {favs.length > 0 && <List title={t('favorites_searches')} items={favs} onRun={(s) => runSearch(s.params, prefs.incognitoDefault)} />}
      <List title={t('recent_saved')} items={saved.slice(0, 6)} onRun={(s) => runSearch(s.params, prefs.incognitoDefault)} />
    </Layout>
  )
}
function List({ title, items, onRun }: { title: string; items: SavedSearch[]; onRun: (s: SavedSearch) => void }) {
  const { t } = useApp()
  return (
    <section className="mb-6">
      <h2 className="font-semibold mb-2">{title}</h2>
      {items.length ? <div className="grid gap-2 sm:grid-cols-2">{items.map((s) => (
        <button key={s.id} onClick={() => onRun(s)} className="card text-start hover:border-brand">
          <div className="font-medium">{s.favorite ? '★ ' : ''}{s.name}</div><ParamsLine p={s.params} />
        </button>))}</div> : <p className="text-sm text-muted">{t('none_yet')}</p>}
    </section>
  )
}

// ------------------------------------------------------------------ saved searches
export function Saved() {
  const { t, store, runSearch, prefs, bump } = useApp()
  const act = useAct()
  const [items, err] = useLoad(() => store.listSaved(), [] as SavedSearch[], [store])
  const [folders] = useLoad(() => store.listFolders(), [] as Folder[], [store])
  const [folder, setFolder] = useState('')
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<SavedSearch | undefined>()
  const shown = items.filter((s) => (!folder || s.folder_id === folder) &&
    (!filter || [s.name, s.description, s.params.q, ...s.tags].join(' ').toLowerCase().includes(filter.toLowerCase())))
  return (
    <Layout title={t('nav_saved')}>
      <h1 className="text-2xl font-bold mb-4">{t('nav_saved')}</h1>
      {err && <p className="text-bad mb-3">{err}</p>}
      <div className="flex flex-wrap gap-2 mb-4">
        <input id="saved-filter" className="input !w-auto flex-1" placeholder={t('search') + '…'} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <select id="saved-folder" className="input !w-auto" value={folder} onChange={(e) => setFolder(e.target.value)}>
          <option value="">{t('folder')}: —</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        {folder && <Confirm text={t('confirm_delete')} onYes={() => act(async () => { await store.deleteFolder(folder); setFolder(''); bump() })}>
          {(ask) => <button className="btn-ghost" onClick={ask}>{t('delete')} {t('folder')}</button>}</Confirm>}
        <button className="btn-ghost" onClick={() => act(async () => download('omnisearch-saved.json', await store.listSaved()))}>{t('export_json')}</button>
      </div>
      {shown.length ? <ul className="space-y-2">{shown.map((s) => (
        <li key={s.id} className="card">
          <div className="flex items-start gap-2">
            <button aria-label={t('favorite')} aria-pressed={s.favorite} className={`text-xl leading-none ${s.favorite ? 'text-warn' : 'text-muted'}`}
              onClick={() => act(async () => { await store.updateSaved(s.id, { favorite: !s.favorite }); bump() })}>★</button>
            <div className="flex-1 min-w-0">
              <div className="font-semibold">{s.name}</div>
              <div className="text-sm break-words">«{s.params.q}»</div>
              {s.description && <div className="text-sm text-muted">{s.description}</div>}
              <ParamsLine p={s.params} />
              {s.tags.length > 0 && <div className="flex flex-wrap gap-1 mt-1">{s.tags.map((g) => <span key={g} className="chip text-xs !py-0">{g}</span>)}</div>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <button className="btn" onClick={() => runSearch(s.params, prefs.incognitoDefault)}>{t('repeat')}</button>
            <button className="btn-ghost" onClick={() => setEditing(s)}>{t('edit')}</button>
            <button className="btn-ghost" onClick={() => act(async () => { const { id: _i, created_at: _c, updated_at: _u, ...rest } = s; void _i; void _c; void _u; await store.saveSearch({ ...rest, name: s.name + ' (2)' }); bump() })}>{t('duplicate')}</button>
            <Confirm text={t('confirm_delete')} onYes={() => act(async () => { await store.deleteSaved(s.id); bump() })}>
              {(ask) => <button className="btn-ghost text-bad" onClick={ask}>{t('delete')}</button>}</Confirm>
          </div>
        </li>))}</ul> : <Empty>{t('none_yet')}</Empty>}
      <SaveDialog open={!!editing} onClose={() => setEditing(undefined)} params={editing?.params ?? emptyParams(prefs)} editing={editing} />
    </Layout>
  )
}

// ------------------------------------------------------------------ history
export function History() {
  const { t, store, runSearch, bump, toast } = useApp()
  const act = useAct()
  const [items, err] = useLoad(() => store.listHistory(), [] as HistoryItem[], [store])
  const [snaps] = useLoad(() => listSnapshots().catch(() => [] as Snapshot[]), [] as Snapshot[], [])
  const [filter, setFilter] = useState('')
  const [old, setOld] = useState('')
  const keys = useMemo(() => new Set(snaps.map((x) => x.key)), [snaps])
  const hits = useMemo(() => searchSnapshots(snaps, old), [snaps, old])
  const shown = items.filter((h) => !filter || h.params.q.toLowerCase().includes(filter.toLowerCase()))
  return (
    <Layout title={t('nav_history')}>
      <h1 className="text-2xl font-bold mb-4">{t('nav_history')}</h1>
      {err && <p className="text-bad mb-3">{err}</p>}

      <section className="card mb-5" id="old-search">
        <h2 className="font-semibold">{t('old_title')}</h2>
        <p className="text-xs text-muted mb-2">{t('old_hint')}</p>
        <input id="old-q" className="input" placeholder={t('search') + '…'} value={old} onChange={(e) => setOld(e.target.value)} />
        {old.trim() && (hits.length ? <ul className="mt-3 space-y-2" id="old-hits">{hits.map(({ item, snap }) => (
          <li key={item.url} className="border-t border-line pt-2">
            <a href={item.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand break-words"
              onClick={(e) => { e.preventDefault(); openOutside(item.url).catch(() => toast(t('error'), true)) }}>{item.title}</a>
            {item.snippet && <p className="text-sm break-words">{item.snippet}</p>}
            <div className="text-xs text-muted">{item.sources.map((s) => providerById(s)?.name).join('، ')} · {t('old_from')} «{snap.params.q}» · {new Date(snap.at).toLocaleDateString()}</div>
          </li>))}</ul> : <p className="text-sm text-muted mt-3" id="old-none">{t('old_none')}</p>)}
      </section>

      <div className="flex flex-wrap gap-2 mb-4">
        <input id="hist-filter" className="input !w-auto flex-1" placeholder={t('search') + '…'} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button className="btn-ghost" onClick={() => act(async () => download('omnisearch-history.json', await store.listHistory()))}>{t('export_json')}</button>
        <Confirm text={t('confirm_delete')} onYes={() => act(async () => { await store.clearHistory(); await clearSnapshots().catch(() => {}); bump() })}>
          {(ask) => <button className="btn-ghost text-bad" onClick={ask} disabled={!items.length}>{t('delete_history')}</button>}</Confirm>
        {snaps.length > 0 && <Confirm text={t('confirm_delete')} onYes={() => act(async () => { await clearSnapshots(); bump() })}>
          {(ask) => <button className="btn-ghost text-bad" id="snaps-clear" onClick={ask}>{t('snaps_clear')}</button>}</Confirm>}
      </div>
      {shown.length ? <ul className="space-y-2">{shown.map((h) => (
        <li key={h.id} className="card flex flex-wrap items-center gap-3" data-history={h.params.q}>
          <div className="flex-1 min-w-0"><div className="font-medium break-words">{h.params.q}</div><ParamsLine p={h.params} />
            <div className="text-xs text-muted">{new Date(h.created_at).toLocaleString()}</div></div>
          {keys.has(paramsKey(h.params)) && <a className="btn-ghost" data-snap href={'#/results?p=' + encodeParams(h.params) + '&snap=1'}>{t('snap_open')}</a>}
          <button className="btn-ghost" onClick={() => runSearch(h.params, false)}>{t('repeat')}</button>
          <button className="btn-ghost" aria-label={t('delete')} onClick={() => act(async () => {
            await store.deleteHistory(h.id)
            if (!items.some((x) => x.id !== h.id && paramsKey(x.params) === paramsKey(h.params))) await deleteSnapshot(paramsKey(h.params)).catch(() => {})
            bump()
          })}>✕</button>
        </li>))}</ul> : <Empty>{t('history_empty')}</Empty>}
    </Layout>
  )
}

// ------------------------------------------------------------------ favorite results (added from the results page in phase 2)
export function Favorites() {
  const { t, store, bump, toast } = useApp()
  const act = useAct()
  const [items, err] = useLoad(() => store.listFavorites(), [] as FavoriteResult[], [store])
  const [filter, setFilter] = useState('')
  const shown = items.filter((f) => !filter || [f.title, f.snippet, f.url, f.note, f.source].join(' ').toLowerCase().includes(filter.toLowerCase()))
  return (
    <Layout title={t('nav_favorites')}>
      <h1 className="text-2xl font-bold mb-4">{t('nav_favorites')}</h1>
      {err && <p className="text-bad mb-3">{err}</p>}
      {items.length > 0 && <div className="flex flex-wrap gap-2 mb-4">
        <input id="fav-filter" className="input !w-auto flex-1" placeholder={t('search') + '…'} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button className="btn-ghost" onClick={() => download('omnisearch-favorites.json', items)}>{t('export_json')}</button>
      </div>}
      {shown.length ? <ul className="space-y-2">{shown.map((f) => (
        <li key={f.id} className="card">
          <a href={f.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand break-words">{f.title || f.url}</a>
          <div className="text-xs text-muted break-all">{f.source} · {f.url}</div>
          {f.snippet && <p className="text-sm mt-1">{f.snippet}</p>}
          <textarea className="input mt-2 py-2" rows={2} placeholder={t('notes')} defaultValue={f.note}
            onBlur={(e) => e.target.value !== f.note && act(() => store.updateFavorite(f.id, { note: e.target.value }), t('saved_ok'))} />
          <div className="flex flex-wrap gap-2 mt-2">
            <button className="btn-ghost" onClick={() => openInside(f.url).catch(() => toast(t('error'), true))}>{t('open_inside')}</button>
            <button className="btn-ghost" onClick={() => navigator.clipboard?.writeText(f.url).then(() => toast(t('copied')))}>{t('copy_url')}</button>
            <button className="btn-ghost text-bad" onClick={() => act(async () => { await store.removeFavorite(f.id); bump() })}>{t('remove')}</button>
          </div>
        </li>))}</ul> : <Empty>{t('favorites_empty')}</Empty>}
    </Layout>
  )
}

// ------------------------------------------------------------------ deep research: Gemini in its own interface, with the user's own account
export function Research() {
  const { t, route, toast } = useApp()
  const [q, setQ] = useState(route.query.get('q') || '')
  return (
    <Layout title={t('nav_research')}>
      <h1 className="text-2xl font-bold mb-2">{t('nav_research')}</h1>
      <p className="text-muted mb-4">{t('research_body')}</p>
      <textarea id="research-q" className="input py-3 mb-3" rows={4} value={q} onChange={(e) => setQ(e.target.value)} />
      <a className="btn" href="https://gemini.google.com/" target="_blank" rel="noopener noreferrer"
        onClick={() => { if (q) navigator.clipboard?.writeText(q).then(() => toast(t('copied'))).catch(() => {}) }}>{t('research_open')}</a>
    </Layout>
  )
}

export function Pending({ which }: { which: 'sources' | 'alerts' }) {
  const { t } = useApp()
  return (
    <Layout title={t(which === 'sources' ? 'nav_sources' : 'nav_alerts')}>
      <h1 className="text-2xl font-bold mb-4">{t(which === 'sources' ? 'nav_sources' : 'nav_alerts')}</h1>
      <div className="card text-muted">{which === 'sources' ? t('sources_pending') : t('soon')}</div>
    </Layout>
  )
}
