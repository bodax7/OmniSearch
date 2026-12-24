export type MatchMode = 'exact' | 'approx' | 'all' | 'any'
export type DateRange = 'any' | 'day' | 'week' | 'month' | 'year'

/** Everything needed to reproduce a search exactly. Saved with every saved search and history entry. */
export interface SearchParams {
  q: string
  mode: MatchMode
  exclude: string[]
  countries: string[] // ISO 3166 alpha-2, empty = all
  languages: string[] // ISO 639-1, empty = all
  date: DateRange
  types: string[] // content types, empty = all
  providers: string[] // empty = all enabled
}

export interface SavedSearch {
  id: string
  name: string
  description: string
  tags: string[]
  folder_id: string | null
  favorite: boolean
  params: SearchParams
  created_at: string
  updated_at: string
}
export interface Folder { id: string; name: string; created_at: string }
export interface HistoryItem { id: string; params: SearchParams; created_at: string }
export interface FavoriteResult {
  id: string; url: string; title: string; snippet: string; source: string; note: string; created_at: string
}

export interface Prefs {
  lang: 'ar' | 'en'
  theme: 'system' | 'light' | 'dark'
  mode: MatchMode
  country: string
  language: string
  date: DateRange
  incognitoDefault: boolean
}

export const defaultPrefs: Prefs = { lang: 'ar', theme: 'system', mode: 'approx', country: '', language: '', date: 'any', incognitoDefault: false }

export function emptyParams(p: Prefs, q = ''): SearchParams {
  return { q, mode: p.mode, exclude: [], countries: p.country ? [p.country] : [], languages: p.language ? [p.language] : [], date: p.date, types: [], providers: [] }
}
