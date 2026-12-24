// Results of past searches, kept on this device only (IndexedDB), so they can be reopened offline and searched again.
// One copy per exact set of search parameters: repeating a search replaces its old copy. Private searches are never kept.
import type { SearchParams } from './types'
import type { Item } from '../search/engine'
import { norm } from '../search/engine'

export interface SnapItem { url: string; title: string; snippet: string; sources: string[]; date?: string; site?: string; thumbnail?: string; author?: string; match?: string }
export interface Snapshot { key: string; params: SearchParams; at: string; count: number; items: SnapItem[] }

const DB = 'omni-snapshots', STORE = 'snaps', MAX_SNAPS = 60, MAX_ITEMS = 300

/** Same key for the same search, whatever order the filters were picked in. */
export function paramsKey(p: SearchParams) {
  const s = (a: string[]) => [...(a || [])].map((x) => x.trim().toLowerCase()).filter(Boolean).sort()
  return JSON.stringify([norm(p.q), p.mode, s(p.exclude), s(p.countries), s(p.languages), p.date, s(p.types), s(p.providers)])
}

let dbp: Promise<IDBDatabase> | null = null
function open(): Promise<IDBDatabase> {
  if (!dbp) dbp = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('no storage')); return }
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => { const s = r.result.createObjectStore(STORE, { keyPath: 'key' }); s.createIndex('at', 'at') }
    r.onsuccess = () => res(r.result)
    r.onerror = () => { dbp = null; rej(r.error) }
  })
  return dbp
}
function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then((db) => new Promise<T>((res, rej) => {
    const t = db.transaction(STORE, mode)
    const req = f(t.objectStore(STORE))
    t.oncomplete = () => res(req ? req.result : (undefined as T))
    t.onerror = () => rej(t.error)
    t.onabort = () => rej(t.error)
  }))
}

const compact = (it: Item): SnapItem => ({
  url: it.url, title: it.title, snippet: it.snippet.slice(0, 400), sources: it.sources,
  ...(it.date ? { date: it.date } : {}), ...(it.site ? { site: it.site } : {}), ...(it.thumbnail ? { thumbnail: it.thumbnail } : {}), ...(it.author ? { author: it.author } : {}), match: it.match,
})

export async function saveSnapshot(p: SearchParams, items: Item[]) {
  if (!items.length) return
  const snap: Snapshot = { key: paramsKey(p), params: p, at: new Date().toISOString(), count: items.length, items: items.slice(0, MAX_ITEMS).map(compact) }
  await tx('readwrite', (s) => s.put(snap))
  const all = await listSnapshots()
  if (all.length > MAX_SNAPS) await tx('readwrite', (s) => { all.slice(MAX_SNAPS).forEach((x) => s.delete(x.key)) })
}
export async function getSnapshot(key: string): Promise<Snapshot | undefined> { return tx('readonly', (s) => s.get(key)) }
export async function listSnapshots(): Promise<Snapshot[]> {
  const all = await tx<Snapshot[]>('readonly', (s) => s.getAll())
  return (all || []).sort((a, b) => b.at.localeCompare(a.at))
}
export async function deleteSnapshot(key: string) { await tx('readwrite', (s) => s.delete(key)) }
export async function clearSnapshots() { await tx('readwrite', (s) => s.clear()) }

export interface OldHit { item: SnapItem; snap: Snapshot }
/** Searches inside every kept result list. All the words must appear (Arabic letters normalised). */
export function searchSnapshots(snaps: Snapshot[], text: string, limit = 200): OldHit[] {
  const ws = norm(text).split(' ').filter(Boolean)
  if (!ws.length) return []
  const out: OldHit[] = [], seen = new Set<string>()
  for (const snap of snaps) for (const item of snap.items) {
    if (seen.has(item.url)) continue
    const hay = norm(item.title + ' ' + item.snippet + ' ' + (item.site || '') + ' ' + safeDecode(item.url))
    if (ws.every((w) => hay.includes(w))) { seen.add(item.url); out.push({ item, snap }); if (out.length >= limit) return out }
  }
  return out
}
const safeDecode = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
