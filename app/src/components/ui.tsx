import { useEffect, useState, type ReactNode } from 'react'
import { useApp, useAct } from '../context'
import { countryList, countryName, languageList, languageName } from '../lib/geo'
import type { DateRange, Folder, MatchMode, SavedSearch, SearchParams } from '../lib/types'
import type { Key } from '../i18n'
import { paramsKey } from '../lib/snapshots'

const NAV: { name: string; key: Key; icon: string; main?: boolean }[] = [
  { name: 'home', key: 'nav_home', icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', main: true },
  { name: 'saved', key: 'nav_saved', icon: 'M6 3h12v18l-6-4-6 4z', main: true },
  { name: 'history', key: 'nav_history', icon: 'M12 7v5l3 2M3 12a9 9 0 1 0 3-6.7M3 4v4h4', main: true },
  { name: 'favorites', key: 'nav_favorites', icon: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z', main: true },
  { name: 'research', key: 'nav_research', icon: 'M4 5h16M4 12h10M4 19h7M17 15l4 4M15 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6z' },
  { name: 'sources', key: 'nav_sources', icon: 'M4 6h16v4H4zM4 14h16v4H4z' },
  { name: 'alerts', key: 'nav_alerts', icon: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20h4' },
  { name: 'settings', key: 'nav_settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 1-2-2V4h-4v2L9 8 7 7l-2 4 2 1v0l-2 1 2 4 2-1 2 2v2h4v-2l2-2 2 1 2-4z', main: true },
]

export function Icon({ d, className = 'w-5 h-5' }: { d: string; className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
}

export function Layout({ children, title }: { children: ReactNode; title?: string }) {
  const { t, route, user, store } = useApp()
  const offline = (store as { offline?: boolean }).offline
  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden md:flex md:flex-col w-60 shrink-0 border-e border-line bg-card min-h-screen p-4 gap-1 sticky top-0">
        <a href="#/" className="flex items-center gap-2 mb-6 font-bold text-lg"><img src="./icon.svg" alt="" className="w-8 h-8" />{t('appName')}</a>
        {NAV.map((n) => (
          <a key={n.name} href={'#/' + (n.name === 'home' ? '' : n.name)} aria-current={route.name === n.name ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-xl px-3 min-h-[44px] ${route.name === n.name ? 'bg-brand/10 text-brand font-semibold' : 'hover:bg-line/40'}`}>
            <Icon d={n.icon} />{t(n.key)}
          </a>
        ))}
        <div className="mt-auto text-xs text-muted">{user ? user.email : t('local_mode')}</div>
      </aside>
      <div className="flex-1 min-w-0 pb-24 md:pb-8">
        <header className="md:hidden flex items-center gap-2 px-4 h-14 border-b border-line bg-card sticky top-0 z-10">
          <a href="#/" className="flex items-center gap-2 font-bold"><img src="./icon.svg" alt="" className="w-7 h-7" />{title || t('appName')}</a>
          <a href="#/research" className="ms-auto btn-ghost !min-h-[38px] !px-2" aria-label={t('nav_research')}><Icon d={NAV[4].icon} /></a>
          <a href="#/sources" className="btn-ghost !min-h-[38px] !px-2" aria-label={t('nav_sources')}><Icon d={NAV[5].icon} /></a>
        </header>
        {offline && <div className="bg-warn/15 text-warn text-sm px-4 py-2 text-center">{t('offline_cached')}</div>}
        <main className="max-w-4xl mx-auto p-4 md:p-8">{children}</main>
      </div>
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-card border-t border-line flex justify-around pb-[env(safe-area-inset-bottom)] z-20">
        {NAV.filter((n) => n.main).map((n) => (
          <a key={n.name} href={'#/' + (n.name === 'home' ? '' : n.name)} aria-current={route.name === n.name ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 flex-1 text-xs ${route.name === n.name ? 'text-brand font-semibold' : 'text-muted'}`}>
            <Icon d={n.icon} />{t(n.key)}
          </a>
        ))}
      </nav>
    </div>
  )
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 bg-black/40 flex items-end md:items-center justify-center" onClick={onClose}>
      <div role="dialog" aria-modal aria-label={title} className="bg-card w-full md:max-w-lg rounded-t-2xl md:rounded-2xl p-5 max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold mb-4">{title}</h2>
        {children}
      </div>
    </div>
  )
}

export function Confirm({ text, onYes, children }: { text: string; onYes: () => void; children: (ask: () => void) => ReactNode }) {
  const { t } = useApp()
  const [open, setOpen] = useState(false)
  return (
    <>
      {children(() => setOpen(true))}
      <Modal open={open} onClose={() => setOpen(false)} title={text}>
        <div className="flex gap-2">
          <button className="btn !bg-bad flex-1" onClick={() => { setOpen(false); onYes() }}>{t('delete')}</button>
          <button className="btn-ghost flex-1" onClick={() => setOpen(false)}>{t('cancel')}</button>
        </div>
      </Modal>
    </>
  )
}

const MODES: [MatchMode, Key][] = [['approx', 'mode_approx'], ['exact', 'mode_exact'], ['all', 'mode_all'], ['any', 'mode_any']]
const DATES: [DateRange, Key][] = [['any', 'date_any'], ['day', 'date_day'], ['week', 'date_week'], ['month', 'date_month'], ['year', 'date_year']]
type SetP = (patch: Partial<SearchParams>) => void
export function ModePicker({ p, set }: { p: SearchParams; set: SetP }) {
  const { t } = useApp()
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('mode')}>
      {MODES.map(([m, k]) => (
        <button type="button" key={m} role="radio" aria-checked={p.mode === m} onClick={() => set({ mode: m })}
          className={`chip min-h-[36px] ${p.mode === m ? 'bg-brand text-white border-brand' : 'bg-card'}`}>{t(k)}</button>
      ))}
    </div>
  )
}
/** Country, language, date and words to leave out. Used in the search box and when editing a saved search. */
export function FiltersEditor({ p, set, idp = 'f' }: { p: SearchParams; set: SetP; idp?: string }) {
  const { t, prefs } = useApp()
  const [ex, setEx] = useState(p.exclude.join('، '))
  useEffect(() => setEx(p.exclude.join('، ')), [p.exclude])
  return (
    <div className="card grid gap-3 sm:grid-cols-3">
      <label><span className="label">{t('country')}</span>
        <select id={idp + '-country'} className="input" value={p.countries[0] || ''} onChange={(e) => set({ countries: e.target.value ? [e.target.value] : [] })}>
          <option value="">{t('any_country')}</option>
          {countryList(prefs.lang).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select></label>
      <label><span className="label">{t('language')}</span>
        <select id={idp + '-lang'} className="input" value={p.languages[0] || ''} onChange={(e) => set({ languages: e.target.value ? [e.target.value] : [] })}>
          <option value="">{t('any_language')}</option>
          {languageList(prefs.lang).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select></label>
      <label><span className="label">{t('date')}</span>
        <select id={idp + '-date'} className="input" value={p.date} onChange={(e) => set({ date: e.target.value as DateRange })}>
          {DATES.map(([d, k]) => <option key={d} value={d}>{t(k)}</option>)}
        </select></label>
      <label className="sm:col-span-3"><span className="label">{t('exclude_words')}</span>
        <input id={idp + '-exclude'} className="input" value={ex} placeholder={t('exclude_hint')} onChange={(e) => setEx(e.target.value)}
          onBlur={() => set({ exclude: ex.split(/[,،]/).map((x) => x.trim()).filter(Boolean) })} /></label>
    </div>
  )
}

/** The search box and its filters. Every option here is part of the saved search parameters. */
export function SearchForm({ initial, big }: { initial: SearchParams; big?: boolean }) {
  const { t, prefs, runSearch } = useApp()
  const [p, setP] = useState<SearchParams>(initial)
  const [incognito, setIncognito] = useState(prefs.incognitoDefault)
  const [open, setOpen] = useState(false)
  useEffect(() => setP(initial), [initial])
  const set = (patch: Partial<SearchParams>) => setP((cur) => ({ ...cur, ...patch }))
  return (
    <form role="search" onSubmit={(e) => {
      e.preventDefault()
      const exEl = (e.currentTarget.querySelector('#f-exclude') as HTMLInputElement | null)
      const exclude = exEl ? exEl.value.split(/[,،]/).map((x) => x.trim()).filter(Boolean) : p.exclude
      runSearch({ ...p, q: p.q.trim(), exclude }, incognito)
    }} className="space-y-3">
      <div className={`flex items-center gap-2 bg-card border border-line rounded-2xl px-3 ${big ? 'min-h-[60px] shadow-sm' : 'min-h-[52px]'} focus-within:border-brand`}>
        <Icon d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3" className="w-5 h-5 text-muted shrink-0" />
        <input id="q" value={p.q} onChange={(e) => set({ q: e.target.value })} placeholder={t('search_placeholder')} autoComplete="off" enterKeyHint="search"
          className="flex-1 bg-transparent outline-none text-base min-w-0 py-2" aria-label={t('search')} />
        {p.q && <button type="button" className="text-muted px-2" onClick={() => set({ q: '' })} aria-label={t('clear')}>✕</button>}
        <button className="btn !min-h-[40px]" disabled={!p.q.trim()}>{t('search')}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <ModePicker p={p} set={set} />
        <button type="button" className="chip min-h-[36px] bg-card ms-auto" aria-expanded={open} onClick={() => setOpen(!open)}>⚙︎ {t('country')} · {t('language')} · {t('date')}</button>
      </div>
      {open && <FiltersEditor p={p} set={set} />}
      <label className="flex items-center gap-2 text-sm text-muted">
        <input id="f-private" type="checkbox" className="w-5 h-5 accent-[rgb(var(--brand))]" checked={incognito} onChange={(e) => setIncognito(e.target.checked)} />
        {t('incognito')}{incognito && <span className="text-xs">— {t('incognito_hint')}</span>}
      </label>
    </form>
  )
}

export function ParamsLine({ p }: { p: SearchParams }) {
  const { t, prefs } = useApp()
  const modeKey: Record<MatchMode, Key> = { approx: 'mode_approx', exact: 'mode_exact', all: 'mode_all', any: 'mode_any' }
  const dateKey: Record<DateRange, Key> = { any: 'date_any', day: 'date_day', week: 'date_week', month: 'date_month', year: 'date_year' }
  const bits = [t(modeKey[p.mode]), p.countries.length ? p.countries.map((c) => countryName(c, prefs.lang)).join('، ') : t('any_country'),
    p.languages.length ? p.languages.map((c) => languageName(c, prefs.lang)).join('، ') : t('any_language'), t(dateKey[p.date]),
    ...(p.exclude?.length ? [t('without') + ' ' + p.exclude.join('، ')] : [])]
  return <span className="text-xs text-muted">{bits.join(' · ')}</span>
}

/** Save (or edit) a search: name, description, tags, folder, favorite. */
export function SaveDialog({ open, onClose, params, editing }: { open: boolean; onClose: () => void; params: SearchParams; editing?: SavedSearch }) {
  const { t, store, bump } = useApp()
  const act = useAct()
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [tags, setTags] = useState('')
  const [folder, setFolder] = useState('')
  const [fav, setFav] = useState(false)
  const [folders, setFolders] = useState<Folder[]>([])
  const [newFolder, setNewFolder] = useState('')
  const [ps, setPs] = useState<SearchParams>(params)
  const [same, setSame] = useState<SavedSearch | null>(null)
  useEffect(() => {
    if (!open) return
    setName(editing?.name ?? params.q); setDesc(editing?.description ?? ''); setTags((editing?.tags ?? []).join('، '))
    setFolder(editing?.folder_id ?? ''); setFav(editing?.favorite ?? false); setNewFolder(''); setPs(editing?.params ?? params)
    store.listFolders().then(setFolders).catch(() => setFolders([]))
    // Duplicate detection: the same search may already be saved under another name.
    store.listSaved().then((all) => setSame(all.find((x) => x.id !== editing?.id && paramsKey(x.params) === paramsKey(editing?.params ?? params)) || null)).catch(() => setSame(null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, store])
  const submit = () => act(async () => {
    let folder_id = folder || null
    if (newFolder.trim()) folder_id = (await store.addFolder(newFolder.trim())).id
    const exEl = document.getElementById('e-exclude') as HTMLInputElement | null
    const finalParams = { ...ps, q: ps.q.trim() || params.q, ...(exEl ? { exclude: exEl.value.split(/[,،]/).map((x) => x.trim()).filter(Boolean) } : {}) }
    const row = { name: name.trim() || finalParams.q, description: desc.trim(), tags: tags.split(/[,،]/).map((x) => x.trim()).filter(Boolean), folder_id, favorite: fav, params: finalParams }
    if (editing) await store.updateSaved(editing.id, row); else await store.saveSearch(row)
    bump(); onClose()
  }, t('saved_ok'))
  return (
    <Modal open={open} onClose={onClose} title={editing ? t('edit') : t('save_search')}>
      <div className="space-y-3">
        {same && <p className="text-sm text-warn" id="s-same">{t('already_saved')} «{same.name}»</p>}
        <label className="block"><span className="label">{t('name')}</span><input id="s-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block"><span className="label">{t('description')}</span><input id="s-desc" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
        <label className="block"><span className="label">{t('tags')}</span><input id="s-tags" className="input" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label><span className="label">{t('folder')}</span>
            <select id="s-folder" className="input" value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value="">{t('no_folder')}</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select></label>
          <label><span className="label">{t('new_folder')}</span><input id="s-newfolder" className="input" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} /></label>
        </div>
        {editing && <details className="space-y-2" id="s-filters"><summary className="cursor-pointer font-medium">{t('edit_filters')}</summary>
          <label className="block"><span className="label">{t('search')}</span><input id="e-q" className="input" value={ps.q} onChange={(e) => setPs({ ...ps, q: e.target.value })} /></label>
          <ModePicker p={ps} set={(x) => setPs((c) => ({ ...c, ...x }))} />
          <FiltersEditor p={ps} set={(x) => setPs((c) => ({ ...c, ...x }))} idp="e" />
        </details>}
        <label className="flex items-center gap-2"><input id="s-fav" type="checkbox" className="w-5 h-5" checked={fav} onChange={(e) => setFav(e.target.checked)} />{t('favorite')}</label>
        <div className="flex gap-2 pt-2"><button className="btn flex-1" onClick={submit}>{t('save')}</button><button className="btn-ghost flex-1" onClick={onClose}>{t('cancel')}</button></div>
      </div>
    </Modal>
  )
}

export function Empty({ children }: { children: ReactNode }) { return <div className="text-center text-muted py-10">{children}</div> }
