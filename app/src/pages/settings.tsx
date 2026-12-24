import { useState } from 'react'
import { download, useAct, useApp } from '../context'
import { Confirm, Layout } from '../components/ui'
import { CloudStore, LocalStore, cloudConfigured, supabase } from '../lib/data'
import { countryList, languageList } from '../lib/geo'
import type { DateRange, MatchMode, Prefs } from '../lib/types'

export function Settings() {
  const { t, prefs, setPrefs } = useApp()
  const opt = <K extends keyof Prefs>(k: K) => ({ value: String(prefs[k]), onChange: (e: { target: { value: string } }) => setPrefs({ [k]: e.target.value } as Partial<Prefs>) })
  return (
    <Layout title={t('nav_settings')}>
      <h1 className="text-2xl font-bold mb-4">{t('nav_settings')}</h1>
      <section className="card grid gap-3 sm:grid-cols-2 mb-4">
        <label><span className="label">{t('settings_lang')}</span>
          <select id="set-lang" className="input" {...opt('lang')}><option value="ar">العربية</option><option value="en">English</option></select></label>
        <label><span className="label">{t('theme')}</span>
          <select id="set-theme" className="input" {...opt('theme')}>
            <option value="system">{t('theme_system')}</option><option value="light">{t('theme_light')}</option><option value="dark">{t('theme_dark')}</option>
          </select></label>
      </section>
      <section className="card mb-4">
        <h2 className="font-semibold mb-3">{t('defaults')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label><span className="label">{t('mode')}</span>
            <select id="set-mode" className="input" value={prefs.mode} onChange={(e) => setPrefs({ mode: e.target.value as MatchMode })}>
              <option value="approx">{t('mode_approx')}</option><option value="exact">{t('mode_exact')}</option><option value="all">{t('mode_all')}</option><option value="any">{t('mode_any')}</option>
            </select></label>
          <label><span className="label">{t('date')}</span>
            <select id="set-date" className="input" value={prefs.date} onChange={(e) => setPrefs({ date: e.target.value as DateRange })}>
              <option value="any">{t('date_any')}</option><option value="day">{t('date_day')}</option><option value="week">{t('date_week')}</option><option value="month">{t('date_month')}</option><option value="year">{t('date_year')}</option>
            </select></label>
          <label><span className="label">{t('country')}</span>
            <select id="set-country" className="input" {...opt('country')}><option value="">{t('any_country')}</option>
              {countryList(prefs.lang).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
          <label><span className="label">{t('language')}</span>
            <select id="set-language" className="input" {...opt('language')}><option value="">{t('any_language')}</option>
              {languageList(prefs.lang).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        </div>
      </section>
      <section className="card mb-4">
        <h2 className="font-semibold mb-2">{t('privacy')}</h2>
        <label className="flex items-center gap-2 mb-2"><input id="set-incognito" type="checkbox" className="w-5 h-5" checked={prefs.incognitoDefault} onChange={(e) => setPrefs({ incognitoDefault: e.target.checked })} />{t('default_incognito')}</label>
        <p className="text-sm text-muted">{t('analytics_off')}</p>
      </section>
      <Account />
      <p className="text-xs text-muted text-center mt-6">{t('version')} 0.2.3</p>
    </Layout>
  )
}

function Account() {
  const { t, user, store, bump, toast } = useApp()
  const act = useAct()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [msg, setMsg] = useState('')
  const sb = supabase()

  const exportBtn = <button className="btn-ghost" onClick={() => act(async () => download('omnisearch-my-data.json', await store.exportAll()))}>{t('export_account')}</button>

  if (!cloudConfigured || !sb) {
    return (
      <section className="card">
        <h2 className="font-semibold mb-2">{t('account')}: {t('local_mode')}</h2>
        <p className="text-sm text-muted mb-3">{t('cloud_not_set')}</p>
        <div className="flex flex-wrap gap-2">{exportBtn}
          <Confirm text={t('delete_account_confirm')} onYes={() => { (store as LocalStore).wipe(); bump(); toast(t('saved_ok')) }}>
            {(ask) => <button className="btn-ghost text-bad" onClick={ask}>{t('delete_history')} + {t('nav_saved')}</button>}</Confirm>
        </div>
      </section>
    )
  }
  if (user && store instanceof CloudStore) {
    return (
      <section className="card">
        <h2 className="font-semibold mb-1">{t('account')}</h2>
        <p className="text-sm mb-3">{user.email} · <span className="text-ok">{t('synced')}</span></p>
        <div className="flex flex-wrap gap-2">
          {exportBtn}
          <button className="btn-ghost" onClick={() => act(async () => { await copyLocalTo(store); bump() }, t('saved_ok'))}>{t('local_mode')} → {t('cloud_mode')}</button>
          <button className="btn-ghost" onClick={() => act(() => sb.auth.signOut())}>{t('sign_out')}</button>
          <Confirm text={t('delete_account_confirm')} onYes={() => act(() => store.deleteAccount())}>
            {(ask) => <button className="btn-ghost text-bad" onClick={ask}>{t('delete_account')}</button>}</Confirm>
        </div>
      </section>
    )
  }
  const submit = () => act(async () => {
    setMsg('')
    if (mode === 'in') {
      const { error } = await sb.auth.signInWithPassword({ email, password: pass })
      if (error) throw new Error(error.message)
    } else {
      const { data, error } = await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: location.href.split('#')[0] } })
      if (error) throw new Error(error.message)
      if (!data.session) setMsg(t('check_email'))
    }
  })
  return (
    <section className="card">
      <h2 className="font-semibold mb-1">{t('account')}</h2>
      <p className="text-sm text-muted mb-3">{t('local_mode_hint')}</p>
      <div className="flex gap-2 mb-3">
        <button className={mode === 'in' ? 'btn' : 'btn-ghost'} onClick={() => setMode('in')}>{t('sign_in')}</button>
        <button className={mode === 'up' ? 'btn' : 'btn-ghost'} onClick={() => setMode('up')}>{t('sign_up')}</button>
      </div>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <label className="block"><span className="label">{t('email')}</span><input id="acc-email" type="email" autoComplete="email" className="input" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="block"><span className="label">{t('password')}</span><input id="acc-pass" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={8} className="input" dir="ltr" value={pass} onChange={(e) => setPass(e.target.value)} required /></label>
        <div className="flex flex-wrap gap-2">
          <button className="btn">{mode === 'in' ? t('sign_in') : t('sign_up')}</button>
          <button type="button" className="btn-ghost" disabled={!email} onClick={() => act(async () => {
            const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] })
            if (error) throw new Error(error.message)
            setMsg(t('reset_sent'))
          })}>{t('forgot')}</button>
        </div>
        {msg && <p className="text-sm text-ok">{msg}</p>}
      </form>
      <div className="mt-3">{exportBtn}</div>
    </section>
  )
}

/** Copies what was saved on this device into the signed-in account (nothing is deleted from the device). */
async function copyLocalTo(cloud: CloudStore) {
  const local = new LocalStore()
  const folders = await local.listFolders()
  const map = new Map<string, string>()
  for (const f of folders) map.set(f.id, (await cloud.addFolder(f.name)).id)
  for (const s of await local.listSaved()) await cloud.saveSearch({ name: s.name, description: s.description, tags: s.tags, favorite: s.favorite, params: s.params, folder_id: s.folder_id ? map.get(s.folder_id) ?? null : null })
  for (const f of await local.listFavorites()) await cloud.addFavorite({ url: f.url, title: f.title, snippet: f.snippet, source: f.source, note: f.note })
  for (const h of (await local.listHistory()).reverse()) await cloud.addHistory(h.params)
}
