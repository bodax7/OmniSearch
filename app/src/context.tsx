import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { dict, type Key } from './i18n'
import { applyTheme, loadPrefs, storePrefs } from './lib/prefs'
import { CloudStore, LocalStore, supabase, type DataStore } from './lib/data'
import type { Prefs, SearchParams } from './lib/types'

interface Ctx {
  t: (k: Key) => string
  prefs: Prefs
  setPrefs: (p: Partial<Prefs>) => void
  store: DataStore
  user: User | null
  toast: (msg: string, bad?: boolean) => void
  route: { name: string; query: URLSearchParams }
  go: (hash: string) => void
  runSearch: (p: SearchParams, incognito: boolean) => void
  refreshKey: number
  bump: () => void
}
const AppCtx = createContext<Ctx>(null as never)
export const useApp = () => useContext(AppCtx)

function parseRoute() {
  const h = location.hash.replace(/^#\/?/, '')
  const [path, qs = ''] = h.split('?')
  return { name: path || 'home', query: new URLSearchParams(qs) }
}
export const encodeParams = (p: SearchParams) => encodeURIComponent(JSON.stringify(p))
export const decodeParams = (s: string | null): SearchParams | null => {
  if (!s) return null
  try { return JSON.parse(s) as SearchParams } catch { return null }
}

const local = new LocalStore()

export function AppProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs)
  const [user, setUser] = useState<User | null>(null)
  const [route, setRoute] = useState(parseRoute)
  const [toastMsg, setToast] = useState<{ msg: string; bad?: boolean } | null>(null)
  const [refreshKey, setRefresh] = useState(0)
  const sb = supabase()

  const store: DataStore = useMemo(() => (sb && user ? new CloudStore(sb, user) : local), [sb, user])

  useEffect(() => { applyTheme(prefs) }, [prefs])
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const f = () => applyTheme(loadPrefs())
    mq?.addEventListener?.('change', f)
    return () => mq?.removeEventListener?.('change', f)
  }, [])
  useEffect(() => {
    const f = () => { setRoute(parseRoute()); window.scrollTo(0, 0) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  useEffect(() => {
    if (!sb) return
    sb.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null))
    const { data } = sb.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null))
    return () => data.subscription.unsubscribe()
  }, [sb])
  // Signed in: take the account's saved preferences.
  useEffect(() => {
    if (store instanceof CloudStore) store.loadPrefs().then((p) => { if (p) setPrefsState((cur) => { const n = { ...cur, ...p }; storePrefs(n); return n }) }).catch(() => {})
  }, [store])

  const t = useCallback((k: Key) => dict[prefs.lang][k] ?? k, [prefs.lang])
  const toast = useCallback((msg: string, bad?: boolean) => { setToast({ msg, bad }); setTimeout(() => setToast(null), 2600) }, [])
  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((cur) => { const n = { ...cur, ...p }; storePrefs(n); store.savePrefs(n).catch(() => {}); return n })
  }, [store])
  const go = useCallback((hash: string) => { location.hash = hash }, [])
  const runSearch = useCallback((p: SearchParams, incognito: boolean) => {
    if (!p.q.trim()) return
    if (!incognito) store.addHistory(p).catch(() => {})
    location.hash = '/results?p=' + encodeParams(p) + (incognito ? '&private=1' : '')
  }, [store])

  const value: Ctx = { t, prefs, setPrefs, store, user, toast, route, go, runSearch, refreshKey, bump: () => setRefresh((x) => x + 1) }
  return (
    <AppCtx.Provider value={value}>
      {children}
      {toastMsg && (
        <div role="status" className={`fixed bottom-24 inset-x-4 mx-auto max-w-sm rounded-xl px-4 py-3 text-center text-white shadow-lg z-50 ${toastMsg.bad ? 'bg-bad' : 'bg-ink/90'}`}>
          {toastMsg.msg}
        </div>
      )}
    </AppCtx.Provider>
  )
}

/** Runs an async action, shows the error in the app's language instead of failing silently. */
export function useAct() {
  const { toast, t } = useApp()
  return useCallback(async (f: () => Promise<unknown>, ok?: string) => {
    try { await f(); if (ok) toast(ok) } catch (e) { toast(t('error') + ': ' + (e instanceof Error ? e.message : String(e)), true) }
  }, [toast, t])
}

export function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
