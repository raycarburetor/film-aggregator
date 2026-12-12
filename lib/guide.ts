import type { CinemaKey, Screening } from '@/types'
import { CINEMAS } from '@/lib/cinemas'
import { foldText, londonDayKey, londonMinutesOfDay } from '@/lib/filters'
import { displayTitle } from '@/lib/title'

/* ----- Dates. Days are YYYY-MM-DD keys in Europe/London ----- */

const TZ = 'Europe/London'
const fmtTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ })

export const timeOf = (s: Screening) => fmtTime.format(new Date(s.screeningStart))
export const dayOf = (s: Screening) => londonDayKey(s.screeningStart)
export const todayKey = () => londonDayKey(new Date().toISOString())

// Noon, so no time zone can move it to another day
const dateOf = (day: string) => new Date(`${day}T12:00:00Z`)
export function addDays(day: string, n: number) {
  const d = dateOf(day)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const part = (day: string, o: Intl.DateTimeFormatOptions) => dateOf(day).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' })
export const weekday = (day: string, style: 'short' | 'long' = 'short') => part(day, { weekday: style })
export const dayNumber = (day: string) => Number(day.slice(8))
export const monthName = (day: string, style: 'short' | 'long' = 'short') => part(day, { month: style })
export const longDay = (day: string) => `${weekday(day, 'long')} ${dayNumber(day)} ${monthName(day, 'long')}`
export const shortDay = (day: string) => `${weekday(day)} ${dayNumber(day)} ${monthName(day)}`

export function plural(n: number, word: string) {
  return `${n.toLocaleString('en-GB')} ${word}${n === 1 ? '' : 's'}`
}

/* ----- Filters ----- */

export type Filters = {
  view: 'time' | 'film'
  q: string
  day: string | null // null: the first day with anything on
  // List every upcoming date. Only used with a search or a watchlist.
  allDates: boolean
  cinemas: CinemaKey[]
  genre: string
  decades: string[]
  minLb: number | null
  watchlist: string
}

export const DEFAULT_FILTERS: Filters = {
  view: 'time', q: '', day: null, allDates: false, cinemas: [], genre: '', decades: [], minLb: null, watchlist: '',
}

// `null` while a watchlist is loading or failed to load
export type WatchlistIds = Set<number> | null

export function showsEveryDate(f: Filters, watchlistIds: WatchlistIds) {
  return f.allDates && (foldText(f.q) !== '' || (f.watchlist !== '' && watchlistIds !== null))
}

// `q` is the old name for `find`, still read so earlier links work. `window`
// chose a week or a month, which no longer exist: such links open on today.
export const FILTER_PARAMS = ['find', 'q', 'day', 'window', 'cinemas', 'genre', 'decades', 'minLb', 'watchlist', 'view']

// Filters ↔ query string, so a filtered page can be linked to. Only
// non-default values are written.
export function filtersToQuery(f: Filters): Record<string, string> {
  const out: Record<string, string> = {}
  const q = f.q.trim()
  // Searches and watchlists cover every date unless the address says otherwise
  const everyDateByDefault = q !== '' || f.watchlist !== ''
  // Not `q`: Google Analytics records that as a site search (see app/layout.tsx)
  if (q) out.find = q
  if (!(f.allDates && everyDateByDefault) && (f.day || everyDateByDefault)) out.day = f.day ?? todayKey()
  if (f.cinemas.length) out.cinemas = f.cinemas.join(',')
  if (f.genre) out.genre = f.genre
  if (f.decades.length) out.decades = f.decades.join(',')
  if (f.minLb != null) out.minLb = String(f.minLb)
  if (f.watchlist) out.watchlist = f.watchlist
  if (f.view !== DEFAULT_FILTERS.view) out.view = f.view
  return out
}

// null when the URL carries no filters
export function filtersFromQuery(sp: URLSearchParams): Filters | null {
  if (!FILTER_PARAMS.some(k => sp.get(k))) return null
  const list = (k: string) => (sp.get(k) || '').split(',').filter(Boolean)
  const day = sp.get('day') || ''
  // A linked day that has since passed would leave the page empty
  const validDay = /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= todayKey() ? day : null
  const q = sp.get('find') || sp.get('q') || ''
  const watchlist = (sp.get('watchlist') || '').trim().toLowerCase()
  const minLb = Number(sp.get('minLb'))
  return {
    view: sp.get('view') === 'film' ? 'film' : 'time',
    q,
    day: validDay,
    allDates: !validDay && (q.trim() !== '' || watchlist !== ''),
    cinemas: CINEMAS.map(c => c.key).filter(k => list('cinemas').includes(k)),
    genre: sp.get('genre') || '',
    decades: list('decades').filter(d => /^\d{3}0s$/.test(d)),
    minLb: minLb > 0 && minLb <= 5 ? minLb : null,
    watchlist,
  }
}

const STORAGE_KEY = 'ic-filters-v2'

// What to remember between visits. Not the day or the search: a new visit
// starts at today.
export function saveFilters(f: Filters) {
  const { view, cinemas, genre, decades, minLb, watchlist } = f
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ view, cinemas, genre, decades, minLb, watchlist })) } catch {}
}

export function loadFilters(): Filters {
  try {
    // v1 is the previous design's, with the same names for these fields
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem('ic-filters-v1') || '{}')
    const watchlist = s.watchlist || ''
    return {
      ...DEFAULT_FILTERS,
      view: s.view === 'film' ? 'film' : 'time',
      cinemas: s.cinemas || [],
      genre: s.genre || '',
      decades: s.decades || [],
      minLb: s.minLb ?? null,
      watchlist,
      allDates: watchlist !== '',
    }
  } catch {
    return DEFAULT_FILTERS
  }
}

const oneDecimal = (n: number) => Math.round(n * 10) / 10

// Everything except the dates
export function applyNonDateFilters(items: Screening[], f: Filters, watchlistIds: WatchlistIds): Screening[] {
  const q = foldText(f.q)
  const cinemas = new Set(f.cinemas)
  const decades = new Set(f.decades.map(d => Number(d.replace(/\D/g, ''))))
  const onList = f.watchlist ? watchlistIds : null
  return items.filter(i => {
    if (cinemas.size > 0 && !cinemas.has(i.cinema)) return false
    if (f.genre && !(i.genres || []).includes(f.genre)) return false
    // Compared as shown, so "3.5+" includes a film listed as 3.5
    if (f.minLb != null && (i.letterboxdRating == null || oneDecimal(i.letterboxdRating) < f.minLb)) return false
    if (decades.size > 0) {
      const y = yearOf(i)
      if (y == null || !decades.has(Math.floor(y / 10) * 10)) return false
    }
    if (onList && !(typeof i.tmdbId === 'number' && onList.has(i.tmdbId))) return false
    if (q && !foldText(i.filmTitle).includes(q) && !foldText(i.director || '').includes(q)) return false
    return true
  })
}

// The filters in use, one entry per removable chip
export function activeFilters(f: Filters): { key: string; label: string; remove: (f: Filters) => Filters }[] {
  return [
    ...f.cinemas.map(c => ({
      key: `cinema-${c}`, label: CINEMAS.find(x => x.key === c)?.label ?? c,
      remove: (p: Filters) => ({ ...p, cinemas: p.cinemas.filter(x => x !== c) }),
    })),
    ...(f.genre ? [{ key: 'genre', label: f.genre, remove: (p: Filters) => ({ ...p, genre: '' }) }] : []),
    ...f.decades.map(d => ({
      key: `decade-${d}`, label: d,
      remove: (p: Filters) => ({ ...p, decades: p.decades.filter(x => x !== d) }),
    })),
    ...(f.minLb != null ? [{ key: 'rating', label: `${f.minLb.toFixed(1)}+ stars`, remove: (p: Filters) => ({ ...p, minLb: null }) }] : []),
    ...(f.watchlist ? [{ key: 'watchlist', label: `${f.watchlist}’s watchlist`, remove: (p: Filters) => ({ ...p, watchlist: '' }) }] : []),
  ]
}

// Single changes that would bring results back, best first. `day` is the one
// being shown, or null when every date is.
export function waysOut(items: Screening[], f: Filters, watchlistIds: WatchlistIds, day: string | null) {
  const count = (next: Filters) =>
    applyNonDateFilters(items, next, watchlistIds).filter(i => !day || dayOf(i) === day).length
  const tries: { label: string; next: Filters; count: number }[] = []
  const add = (label: string, next: Filters) => tries.push({ label, next, count: count(next) })
  if (f.q.trim()) add(`Clear the search “${f.q.trim()}”`, { ...f, q: '' })
  if (f.cinemas.length) add('Include every cinema', { ...f, cinemas: [] })
  if (f.genre) add(`Include genres other than ${f.genre}`, { ...f, genre: '' })
  if (f.decades.length) add('Include every decade', { ...f, decades: [] })
  if (f.minLb != null) add(`Include films below ${f.minLb.toFixed(1)} stars`, { ...f, minLb: null })
  if (f.watchlist && watchlistIds) add(`Include films not on ${f.watchlist}’s watchlist`, { ...f, watchlist: '' })
  if (day) {
    const matches = applyNonDateFilters(items, f, watchlistIds)
    const next = matches.map(dayOf).sort().find(d => d > day)
    if (next) {
      tries.push({ label: `Go to ${longDay(next)}`, next: { ...f, day: next, allDates: false }, count: matches.filter(i => dayOf(i) === next).length })
    }
  }
  return tries.filter(t => t.count > 0).sort((a, b) => b.count - a.count)
}

/* ----- Films ----- */

function detectFormats(title: string): string[] {
  const t = String(title || '').toLowerCase()
  const out: string[] = []
  if (/\b35\s*mm\b/.test(t)) out.push('35mm')
  if (/\b70\s*mm\b/.test(t)) out.push('70mm')
  if (/\b4\s*k\b/.test(t) && /restor/i.test(t)) out.push('4K')
  if (/q\s*&\s*a|q\s*and\s*a\b/.test(t)) out.push('Q&A')
  return out
}

// Formats stored at scrape time, plus any still readable in the title (covers
// rows saved before `formats` existed).
export function formatsOf(i: Screening): string[] {
  return Array.from(new Set([...(i.formats || []), ...detectFormats(i.filmTitle)]))
}

function yearOf(i: Screening): number | null {
  const y = Number((i.releaseDate || '').slice(0, 4))
  return y || i.websiteYear || null
}

// "?" is what some listings give for a surprise film
function directorOf(i: Screening): string | undefined {
  const d = (i.director || '').trim()
  return d && d !== '?' ? d : undefined
}

// `screeningEnd` is start + running time (see scripts/enrich.mjs)
function runtimeOf(i: Screening): number | null {
  if (!i.screeningEnd) return null
  const min = Math.round((Date.parse(i.screeningEnd) - Date.parse(i.screeningStart)) / 60_000)
  return min > 0 && min < 24 * 60 ? min : null
}

export type Film = {
  key: string
  title: string
  year: number | null
  director?: string
  synopsis?: string
  genres: string[]
  letterboxd: number | null
  runtime: number | null
  posterPath?: string
  tmdbId?: number
  screenings: Screening[] // in date order
}

// Some listings shout: "LA BOLA NEGRA" → "La Bola Negra". Short single words
// (RRR, NAZA), numerals and initials are left alone.
function calmCaps(title: string) {
  const isCaps = (t: string) => t === t.toUpperCase() && t !== t.toLowerCase()
  const whole = isCaps(title) && title.length > 6
  const words = title.split(' ')
  return words.map((w, n) => {
    const letters = w.replace(/[^\p{L}]/gu, '')
    if (!isCaps(w) || (!whole && letters.length < 7) || /^[IVX]+$/.test(letters) || /\p{L}\.\p{L}/u.test(w) || !/[AEIOUYÀ-Ý]/.test(letters)) return w
    const lower = w.toLowerCase()
    if (n > 0 && !/[:–-]$/.test(words[n - 1]) && /^(a|an|and|the|of|in|on|at|to|for|from|with|by|or)$/.test(lower)) return lower
    return lower.replace(/(^|[^\p{L}'’])(\p{L})/gu, (_, before, c) => before + c.toUpperCase())
  }).join(' ')
}

const byStart = (a: Screening, b: Screening) => a.screeningStart.localeCompare(b.screeningStart)

function filmKey(i: Screening) {
  const title = displayTitle(i.filmTitle).toLowerCase()
  const director = directorOf(i)
  return typeof i.tmdbId === 'number' ? `tmdb:${i.tmdbId}` : director ? `d:${director.toLowerCase()}|t:${title}` : `t:${title}`
}

// One entry per film, ordered by its next screening
export function groupFilms(items: Screening[]): Film[] {
  const films = new Map<string, Film>()
  for (const i of items.slice().sort(byStart)) {
    const key = filmKey(i)
    const title = calmCaps(displayTitle(i.filmTitle)).replace(/'/g, '’')
    const g = films.get(key)
    if (!g) {
      films.set(key, {
        key, title, year: yearOf(i), director: directorOf(i), synopsis: i.synopsis, genres: i.genres || [],
        letterboxd: i.letterboxdRating ?? null, runtime: runtimeOf(i), posterPath: i.posterPath, tmdbId: i.tmdbId, screenings: [i],
      })
      continue
    }
    const year = yearOf(i)
    if (year != null && (g.year == null || year < g.year)) g.year = year
    if (title.length < g.title.length) g.title = title
    if (!g.genres.length && i.genres) g.genres = i.genres
    g.synopsis ||= i.synopsis
    g.director ||= directorOf(i)
    g.letterboxd ??= i.letterboxdRating ?? null
    g.runtime ??= runtimeOf(i)
    g.posterPath ||= i.posterPath
    g.screenings.push(i)
  }
  return Array.from(films.values())
}

// Title order as a printed guide has it: "The Apartment" is under A
const sortTitle = (t: string) => foldText(t).replace(/^(the|an?) /, '')
export const byTitle = (a: Film, b: Film) => sortTitle(a.title).localeCompare(sortTitle(b.title), 'en', { numeric: true })

const BANDS: [string, number][] = [['Morning', 0], ['Afternoon', 12], ['From 5', 17], ['From 7', 19], ['From 9', 21]]

// One day's screenings by part of the day, leaving out empty parts
export function groupByBand(items: Screening[]): [string, Screening[]][] {
  return BANDS.map(([label, from], n): [string, Screening[]] => {
    const to = BANDS[n + 1]?.[1] ?? 24
    return [label, items.filter(i => {
      const h = londonMinutesOfDay(i.screeningStart) / 60
      return h >= from && h < to
    }).sort(byStart)]
  }).filter(([, l]) => l.length > 0)
}

export function groupByDay(items: Screening[]): [string, Screening[]][] {
  const days = new Map<string, Screening[]>()
  for (const i of items.slice().sort(byStart)) days.set(dayOf(i), [...(days.get(dayOf(i)) || []), i])
  return Array.from(days)
}
