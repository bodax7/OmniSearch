// The app's own data (saved searches, history, folders, favorites) behind one interface,
// kept either on this device only or in the user's Supabase account (with an offline copy on the device).
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { FavoriteResult, Folder, HistoryItem, Prefs, SavedSearch, SearchParams } from './types'

export interface DataStore {
  kind: 'local' | 'cloud'
  listSaved(): Promise<SavedSearch[]>
  saveSearch(s: Omit<SavedSearch, 'id' | 'created_at' | 'updated_at'>): Promise<SavedSearch>
  updateSaved(id: string, patch: Partial<Omit<SavedSearch, 'id' | 'created_at'>>): Promise<void>
  deleteSaved(id: string): Promise<void>
  listFolders(): Promise<Folder[]>
  addFolder(name: string): Promise<Folder>
  deleteFolder(id: string): Promise<void>
  listHistory(): Promise<HistoryItem[]>
  addHistory(p: SearchParams): Promise<void>
  deleteHistory(id: string): Promise<void>
  clearHistory(): Promise<void>
  listFavorites(): Promise<FavoriteResult[]>
  addFavorite(f: Omit<FavoriteResult, 'id' | 'created_at'>): Promise<FavoriteResult>
  updateFavorite(id: string, patch: Partial<Pick<FavoriteResult, 'note' | 'title'>>): Promise<void>
  removeFavorite(id: string): Promise<void>
  savePrefs(p: Prefs): Promise<void>
  exportAll(): Promise<Record<string, unknown>>
}

import { paramsKey } from './snapshots'

const now = () => new Date().toISOString()
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36))
const HISTORY_LIMIT = 500

// ------------------------------------------------------------------ on this device only
interface LocalDB { saved: SavedSearch[]; folders: Folder[]; history: HistoryItem[]; favorites: FavoriteResult[] }
const LKEY = 'omni.local.v1'

export class LocalStore implements DataStore {
  kind = 'local' as const
  private key: string
  constructor(key = LKEY) { this.key = key }
  private read(): LocalDB {
    try { return { saved: [], folders: [], history: [], favorites: [], ...JSON.parse(localStorage.getItem(this.key) || '{}') } }
    catch { return { saved: [], folders: [], history: [], favorites: [] } }
  }
  private write(db: LocalDB) { localStorage.setItem(this.key, JSON.stringify(db)) }
  private mut<T>(f: (db: LocalDB) => T): T { const db = this.read(); const r = f(db); this.write(db); return r }

  async listSaved() { return this.read().saved.sort((a, b) => b.updated_at.localeCompare(a.updated_at)) }
  async saveSearch(s: Omit<SavedSearch, 'id' | 'created_at' | 'updated_at'>) {
    const row: SavedSearch = { ...s, id: uid(), created_at: now(), updated_at: now() }
    return this.mut((db) => { db.saved.push(row); return row })
  }
  async updateSaved(id: string, patch: Partial<SavedSearch>) {
    this.mut((db) => { const r = db.saved.find((x) => x.id === id); if (r) Object.assign(r, patch, { id, updated_at: now() }) })
  }
  async deleteSaved(id: string) { this.mut((db) => { db.saved = db.saved.filter((x) => x.id !== id) }) }
  async listFolders() { return this.read().folders.sort((a, b) => a.name.localeCompare(b.name)) }
  async addFolder(name: string) { const f = { id: uid(), name, created_at: now() }; return this.mut((db) => { db.folders.push(f); return f }) }
  async deleteFolder(id: string) {
    this.mut((db) => { db.folders = db.folders.filter((x) => x.id !== id); db.saved.forEach((s) => { if (s.folder_id === id) s.folder_id = null }) })
  }
  async listHistory() { return this.read().history.sort((a, b) => b.created_at.localeCompare(a.created_at)) }
  async addHistory(p: SearchParams) {
    // A repeated search moves to the top instead of piling up copies.
    const k = paramsKey(p)
    this.mut((db) => { db.history = db.history.filter((h) => paramsKey(h.params) !== k); db.history.push({ id: uid(), params: p, created_at: now() }); db.history = db.history.slice(-HISTORY_LIMIT) })
  }
  async deleteHistory(id: string) { this.mut((db) => { db.history = db.history.filter((x) => x.id !== id) }) }
  async clearHistory() { this.mut((db) => { db.history = [] }) }
  async listFavorites() { return this.read().favorites.sort((a, b) => b.created_at.localeCompare(a.created_at)) }
  async addFavorite(f: Omit<FavoriteResult, 'id' | 'created_at'>) {
    const row = { ...f, id: uid(), created_at: now() }
    return this.mut((db) => { db.favorites.push(row); return row })
  }
  async updateFavorite(id: string, patch: Partial<FavoriteResult>) {
    this.mut((db) => { const r = db.favorites.find((x) => x.id === id); if (r) Object.assign(r, patch, { id }) })
  }
  async removeFavorite(id: string) { this.mut((db) => { db.favorites = db.favorites.filter((x) => x.id !== id) }) }
  async savePrefs() { /* prefs already live on the device */ }
  async exportAll() { return { exported_at: now(), mode: 'local', ...this.read() } }
  wipe() { localStorage.removeItem(this.key) }
}

// ------------------------------------------------------------------ online account (Supabase)
const env = import.meta.env as Record<string, string | undefined>
export const cloudConfigured = !!(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_KEY)
let client: SupabaseClient | null = null
export function supabase(): SupabaseClient | null {
  if (!cloudConfigured) return null
  if (!client) client = createClient(env.VITE_SUPABASE_URL!.replace(/^(https?:\/\/[^/]+).*$/, '$1'), env.VITE_SUPABASE_KEY!.trim())
  return client
}

/** Reads go to the account and refresh an offline copy; when the network is down, reads come from that copy. */
export class CloudStore implements DataStore {
  kind = 'cloud' as const
  offline = false
  private sb: SupabaseClient
  private user: User
  private cache: LocalStore
  constructor(sb: SupabaseClient, user: User) { this.sb = sb; this.user = user; this.cache = new LocalStore('omni.cache.' + user.id) }

  private async list<T>(table: string, order: string, mirror: (rows: T[]) => Promise<void>, fallback: () => Promise<T[]>): Promise<T[]> {
    const { data, error } = await this.sb.from(table).select('*').order(order, { ascending: false }).limit(1000)
    if (error) {
      if (isNetwork(error)) { this.offline = true; return fallback() }
      throw new Error(error.message)
    }
    this.offline = false
    await mirror(data as T[])
    return data as T[]
  }
  private async run(q: PromiseLike<{ error: { message: string } | null }>) { const { error } = await q; if (error) throw new Error(error.message) }
  private mirrorKey(k: keyof LocalDB, rows: unknown[]) {
    const key = 'omni.cache.' + this.user.id
    try { const db = JSON.parse(localStorage.getItem(key) || '{}'); db[k] = rows; localStorage.setItem(key, JSON.stringify(db)) } catch { /* cache is best effort */ }
  }

  listSaved() { return this.list<SavedSearch>('saved_searches', 'updated_at', async (r) => this.mirrorKey('saved', r), () => this.cache.listSaved()) }
  async saveSearch(s: Omit<SavedSearch, 'id' | 'created_at' | 'updated_at'>) {
    const { data, error } = await this.sb.from('saved_searches').insert({ ...s, user_id: this.user.id }).select().single()
    if (error) throw new Error(error.message)
    return data as SavedSearch
  }
  async updateSaved(id: string, patch: Partial<SavedSearch>) {
    const { id: _i, ...rest } = patch as SavedSearch; void _i
    await this.run(this.sb.from('saved_searches').update({ ...rest, updated_at: now() }).eq('id', id))
  }
  async deleteSaved(id: string) { await this.run(this.sb.from('saved_searches').delete().eq('id', id)) }
  listFolders() { return this.list<Folder>('search_folders', 'created_at', async (r) => this.mirrorKey('folders', r), () => this.cache.listFolders()) }
  async addFolder(name: string) {
    const { data, error } = await this.sb.from('search_folders').insert({ name, user_id: this.user.id }).select().single()
    if (error) throw new Error(error.message)
    return data as Folder
  }
  async deleteFolder(id: string) { await this.run(this.sb.from('search_folders').delete().eq('id', id)) }
  listHistory() { return this.list<HistoryItem>('search_history', 'created_at', async (r) => this.mirrorKey('history', r), () => this.cache.listHistory()) }
  async addHistory(p: SearchParams) {
    const k = paramsKey(p)
    const { data } = await this.sb.from('search_history').select('id, params').contains('params', { q: p.q }).limit(200)
    const old = (data as { id: string; params: SearchParams }[] | null)?.filter((h) => paramsKey(h.params) === k).map((h) => h.id) || []
    if (old.length) await this.run(this.sb.from('search_history').delete().in('id', old))
    await this.run(this.sb.from('search_history').insert({ params: p, user_id: this.user.id }))
  }
  async deleteHistory(id: string) { await this.run(this.sb.from('search_history').delete().eq('id', id)) }
  async clearHistory() { await this.run(this.sb.from('search_history').delete().eq('user_id', this.user.id)) }
  listFavorites() { return this.list<FavoriteResult>('favorite_results', 'created_at', async (r) => this.mirrorKey('favorites', r), () => this.cache.listFavorites()) }
  async addFavorite(f: Omit<FavoriteResult, 'id' | 'created_at'>) {
    const { data, error } = await this.sb.from('favorite_results').insert({ ...f, user_id: this.user.id }).select().single()
    if (error) throw new Error(error.message)
    return data as FavoriteResult
  }
  async updateFavorite(id: string, patch: Partial<FavoriteResult>) { await this.run(this.sb.from('favorite_results').update(patch).eq('id', id)) }
  async removeFavorite(id: string) { await this.run(this.sb.from('favorite_results').delete().eq('id', id)) }
  async savePrefs(p: Prefs) { await this.run(this.sb.from('user_preferences').upsert({ user_id: this.user.id, prefs: p, updated_at: now() })) }
  async loadPrefs(): Promise<Partial<Prefs> | null> {
    const { data } = await this.sb.from('user_preferences').select('prefs').eq('user_id', this.user.id).maybeSingle()
    return (data?.prefs as Partial<Prefs>) ?? null
  }
  async exportAll() {
    const [saved, folders, history, favorites] = await Promise.all([this.listSaved(), this.listFolders(), this.listHistory(), this.listFavorites()])
    return { exported_at: now(), mode: 'cloud', email: this.user.email, saved, folders, history, favorites }
  }
  async deleteAccount() {
    const { error } = await this.sb.rpc('delete_my_account')
    if (error) throw new Error(error.message)
    this.cache.wipe()
    await this.sb.auth.signOut()
  }
}

function isNetwork(e: { message?: string }) { return /fetch|network|Failed to fetch|NetworkError/i.test(e.message || '') }
