import { defaultPrefs, type Prefs } from './types'

const KEY = 'omni.prefs.v1'
export function loadPrefs(): Prefs {
  try { return { ...defaultPrefs, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...defaultPrefs } }
}
export function storePrefs(p: Prefs) { try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* storage unavailable: keep in memory */ } }

export function applyTheme(p: Prefs) {
  const dark = p.theme === 'dark' || (p.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', !!dark)
  document.documentElement.lang = p.lang
  document.documentElement.dir = p.lang === 'ar' ? 'rtl' : 'ltr'
}
