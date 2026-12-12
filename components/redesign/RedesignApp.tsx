'use client'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { CinemaKey, Screening } from '@/types'
import { CINEMAS } from '@/lib/cinemas'
import { foldText } from '@/lib/filters'
import { displayTitle } from '@/lib/title'

const CINEMA_MAP_URL: Record<string, string> = Object.fromEntries(
  CINEMAS.map(c => [c.key, `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${c.label}, ${c.address}`)}`])
)
const CINEMA_LABEL: Record<string, string> = Object.fromEntries(CINEMAS.map(c => [c.key, c.label]))
// "The Castle Cinema" → "Castle", for rows that name two cinemas
const CINEMA_SHORT: Record<string, string> = Object.fromEntries(
  CINEMAS.map(c => [c.key, c.label.replace(/^The\s+/, '').replace(/\s+Cinema$/, '')])
)

const TZ = 'Europe/London'
const fmtTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ })
const fmtDayKey = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TZ })
const fmtDayShort = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ })

function formatTime(iso: string) { return fmtTime.format(new Date(iso)) }
function dayKeyOf(iso: string) { return fmtDayKey.format(new Date(iso)) }
function formatDayShort(k: string) {
  const [y, m, d] = k.split('-').map(Number)
  return fmtDayShort.format(new Date(Date.UTC(y, m - 1, d, 12)))
}
function todayKey() {
  return fmtDayKey.format(new Date())
}
function addDaysKey(n: number) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return fmtDayKey.format(d)
}

function plural(n: number, word: string) {
  return `${n.toLocaleString('en-GB')} ${word}${n === 1 ? '' : 's'}`
}

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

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
function formatsOf(i: Screening): string[] {
  return Array.from(new Set([...(i.formats || []), ...detectFormats(i.filmTitle)]))
}

function yearFromItem(i: Screening): number | null {
  if (i.releaseDate) {
    const y = Number(i.releaseDate.slice(0, 4))
    if (Number.isFinite(y)) return y
  }
  if (typeof i.websiteYear === 'number') return i.websiteYear
  return null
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
function formatRuntime(min: number) {
  const h = Math.floor(min / 60)
  const m = min % 60
  return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ')
}

type Filters = {
  view: 'day' | 'film'
  q: string
  window: 'today' | 'week' | 'month'
  customDay: string | null
  cinemas: CinemaKey[]
  genre: string
  decades: string[]
  minLb: number | null
  watchlist: string
  // While a search is active, look beyond the selected dates until the user
  // picks a tab or date again.
  searchAllDates: boolean
}

const DEFAULT_FILTERS: Filters = {
  view: 'day',
  q: '',
  window: 'week',
  customDay: null,
  cinemas: [],
  genre: '',
  decades: [],
  minLb: null,
  watchlist: '',
  searchAllDates: true,
}

// Filters ↔ query string, so a filtered page can be linked to. Only
// non-default values are written.
function filtersToQuery(f: Filters): Record<string, string> {
  const out: Record<string, string> = {}
  const q = f.q.trim()
  // Not `q`: Google Analytics records that as a site search (see app/layout.tsx)
  if (q) out.find = q
  if (!isSearchingAllDates(f)) {
    if (f.customDay) out.day = f.customDay
    // Alongside a search, even the default window is stated: it means "only these dates"
    else if (q || f.window !== DEFAULT_FILTERS.window) out.window = f.window
  }
  if (f.cinemas.length) out.cinemas = f.cinemas.join(',')
  if (f.genre) out.genre = f.genre
  if (f.decades.length) out.decades = f.decades.join(',')
  if (f.minLb != null) out.minLb = String(f.minLb)
  if (f.watchlist) out.watchlist = f.watchlist
  if (f.view !== DEFAULT_FILTERS.view) out.view = f.view
  return out
}

// `q` is the old name for `find`, still read so earlier links work
const FILTER_PARAMS = ['find', 'q', 'day', 'window', 'cinemas', 'genre', 'decades', 'minLb', 'watchlist', 'view']

// null when the URL carries no filters
function filtersFromQuery(sp: URLSearchParams): Filters | null {
  if (!FILTER_PARAMS.some(k => sp.get(k))) return null
  const list = (k: string) => (sp.get(k) || '').split(',').filter(Boolean)
  const day = sp.get('day') || ''
  const win = sp.get('window')
  const minLb = Number(sp.get('minLb'))
  return {
    ...DEFAULT_FILTERS,
    q: sp.get('find') || sp.get('q') || '',
    window: win === 'today' || win === 'week' || win === 'month' ? win : DEFAULT_FILTERS.window,
    // A linked day that has since passed would leave the page empty
    customDay: /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= todayKey() ? day : null,
    cinemas: CINEMAS.map(c => c.key).filter(k => list('cinemas').includes(k)),
    genre: sp.get('genre') || '',
    decades: list('decades').filter(d => /^\d{3}0s$/.test(d)),
    minLb: minLb > 0 && minLb <= 5 ? minLb : null,
    watchlist: (sp.get('watchlist') || '').trim().toLowerCase(),
    searchAllDates: !sp.get('day') && !win,
    view: sp.get('view') === 'film' ? 'film' : 'day',
  }
}

function isSearchingAllDates(f: Filters) {
  return f.searchAllDates && foldText(f.q) !== ''
}

// Inclusive day keys; `hi` is null when there is no upper limit
function dateRange(f: Filters): { lo: string; hi: string | null } {
  const today = todayKey()
  if (isSearchingAllDates(f)) return { lo: today, hi: null }
  if (f.customDay) return { lo: f.customDay, hi: f.customDay }
  if (f.window === 'today') return { lo: today, hi: today }
  return { lo: today, hi: addDaysKey(f.window === 'month' ? 30 : 6) }
}

// `watchlistIds` is null while a watchlist is loading or failed to load
type WatchlistIds = Set<number> | null

// Everything except the dates
function applyNonDateFilters(items: Screening[], f: Filters, watchlistIds: WatchlistIds): Screening[] {
  const q = foldText(f.q)
  const cinemaSet = new Set(f.cinemas)
  const decadeSet = new Set(f.decades.map(d => Number(d.replace(/\D/g, ''))))
  const onList = f.watchlist ? watchlistIds : null

  return items.filter(i => {
    if (cinemaSet.size > 0 && !cinemaSet.has(i.cinema)) return false
    if (f.genre && !(i.genres || []).includes(f.genre)) return false
    if (f.minLb != null) {
      const r = i.letterboxdRating
      if (r == null || r < f.minLb) return false
    }
    if (decadeSet.size > 0) {
      const y = yearFromItem(i)
      if (y == null) return false
      if (!decadeSet.has(Math.floor(y / 10) * 10)) return false
    }
    if (onList && !(typeof i.tmdbId === 'number' && onList.has(i.tmdbId))) return false
    if (q) {
      if (!foldText(i.filmTitle).includes(q) && !foldText(i.director || '').includes(q)) return false
    }
    return true
  })
}

function applyFilters(items: Screening[], f: Filters, watchlistIds: WatchlistIds): Screening[] {
  const { lo, hi } = dateRange(f)
  return applyNonDateFilters(items, f, watchlistIds).filter(i => {
    const dk = dayKeyOf(i.screeningStart)
    return dk >= lo && (!hi || dk <= hi)
  })
}

// The filters in use, one entry per removable chip
function activeFilters(f: Filters): { key: string; label: string; remove: (f: Filters) => Filters }[] {
  return [
    ...f.cinemas.map(c => ({
      key: `cinema-${c}`, label: CINEMA_LABEL[c] ?? c,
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

// Single changes that would bring results back, best first
function waysOut(items: Screening[], f: Filters, watchlistIds: WatchlistIds) {
  const tries: { label: string; next: Filters }[] = []
  if (f.q.trim()) tries.push({ label: `Clear the search “${f.q.trim()}”`, next: { ...f, q: '' } })
  if (f.cinemas.length) tries.push({
    label: f.cinemas.length === 1 ? `Include cinemas other than ${CINEMA_LABEL[f.cinemas[0]]}` : 'Include every cinema',
    next: { ...f, cinemas: [] },
  })
  if (f.genre) tries.push({ label: `Include genres other than ${f.genre}`, next: { ...f, genre: '' } })
  if (f.decades.length) tries.push({ label: 'Include every decade', next: { ...f, decades: [] } })
  if (f.minLb != null) tries.push({ label: `Include films below ${f.minLb.toFixed(1)} stars`, next: { ...f, minLb: null } })
  if (f.watchlist) tries.push({ label: `Include films not on ${f.watchlist}’s watchlist`, next: { ...f, watchlist: '' } })
  if (!isSearchingAllDates(f) && (f.customDay || f.window !== 'month')) {
    tries.push({ label: 'Show the next 30 days', next: { ...f, window: 'month', customDay: null, searchAllDates: false } })
  }
  return tries
    .map(t => ({ ...t, count: applyFilters(items, t.next, watchlistIds).length }))
    .filter(t => t.count > 0)
    .sort((a, b) => b.count - a.count)
}

/* ----- Small utils ----- */
function useClickOutside(ref: React.RefObject<HTMLElement>, handler: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return
    const onDown = (e: MouseEvent) => {
      const el = ref.current
      if (!el) return
      if (!el.contains(e.target as Node)) handler()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handler() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [active, handler, ref])
}

/* ----- Stars / Rating ----- */
function Stars({ rating, size = 13 }: { rating: number; size?: number }) {
  const fills = [1, 2, 3, 4, 5].map(i => Math.max(0, Math.min(1, rating - (i - 1))))
  return (
    <span className="ic-rating">
      <span className="ic-rating__stars" aria-label={`${rating.toFixed(1)} out of 5`}>
        {fills.map((frac, i) => (
          <span key={i} className="ic-rating__star">
            <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
              <path d="M12 2 L14.9 8.63 L22 9.24 L16.54 13.97 L18.18 21 L12 17.27 L5.82 21 L7.46 13.97 L2 9.24 L9.1 8.63 Z" fill="none" stroke="currentColor" strokeWidth="1.2"/>
            </svg>
            <span className="ic-rating__fill" style={{ width: `${frac * 100}%` }}>
              <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
                <path d="M12 2 L14.9 8.63 L22 9.24 L16.54 13.97 L18.18 21 L12 17.27 L5.82 21 L7.46 13.97 L2 9.24 L9.1 8.63 Z" fill="var(--ic-accent)" stroke="var(--ic-accent)" strokeWidth="1.2"/>
              </svg>
            </span>
          </span>
        ))}
      </span>
      <span className="ic-rating__num">{rating.toFixed(1)}</span>
    </span>
  )
}

/* ----- Filter chip + popover ----- */
function FilterChip({
  label, value, active, onClick, children, innerRef,
}: {
  label: string
  value: string | null
  active: boolean
  onClick: () => void
  children?: React.ReactNode
  innerRef: React.RefObject<HTMLDivElement>
}) {
  return (
    <div ref={innerRef} style={{ position: 'relative' }}>
      <button type="button" onClick={onClick} className={cx('ic-chip', active && 'ic-chip--active')}>
        <span className="ic-chip__label">{label}</span>
        {value && <span className="ic-chip__value">{value}</span>}
        <svg className="ic-chip__caret" width="8" height="5" viewBox="0 0 8 5" fill="none" aria-hidden="true">
          <path d="M0 0L4 5L8 0" stroke="currentColor" strokeWidth="1"/>
        </svg>
      </button>
      {children}
    </div>
  )
}

function Popover({ children, width = 280 }: { children: React.ReactNode; width?: number }) {
  return <div className="ic-popover" style={{ width }}>{children}</div>
}

/* Filter body components — rendered inside both desktop popovers and the mobile sheet. */

type CinemaBodyProps = { value: CinemaKey[]; onChange: (v: CinemaKey[]) => void; availableCounts: Record<string, number> }
function CinemaFilterBody({ value, onChange, availableCounts }: CinemaBodyProps) {
  const sorted = useMemo(
    () => CINEMAS.slice().sort((a, b) => a.label.replace(/^The\s+/i, '').localeCompare(b.label.replace(/^The\s+/i, ''))),
    []
  )
  function toggle(k: CinemaKey) {
    onChange(value.includes(k) ? value.filter(x => x !== k) : [...value, k])
  }
  return (
    <>
      <div className="ic-popover__head">
        <span>Cinemas</span>
        {value.length > 0 && <button className="ic-linkbtn" onClick={() => onChange([])}>Clear</button>}
      </div>
      <ul className="ic-checklist">
        {sorted.map(c => {
          const checked = value.includes(c.key)
          const count = availableCounts[c.key] || 0
          return (
            <li key={c.key}>
              <label className="ic-checkrow">
                <input type="checkbox" checked={checked} onChange={() => toggle(c.key)} />
                <span className="ic-check-box" aria-hidden="true" />
                <span className="ic-checkrow__label">{c.label}</span>
                <span className="ic-checkrow__count">{count}</span>
              </label>
            </li>
          )
        })}
      </ul>
    </>
  )
}

function CinemaFilter(props: CinemaBodyProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)
  return (
    <FilterChip label="Cinema" value={props.value.length ? String(props.value.length) : null} active={props.value.length > 0} onClick={() => setOpen(v => !v)} innerRef={ref}>
      {open && <Popover width={320}><CinemaFilterBody {...props} /></Popover>}
    </FilterChip>
  )
}

type DecadeBodyProps = { value: string[]; onChange: (v: string[]) => void }
function DecadeFilterBody({ value, onChange }: DecadeBodyProps) {
  const currentDecade = Math.floor(new Date().getFullYear() / 10) * 10
  const decades: string[] = []
  for (let y = currentDecade; y >= 1920; y -= 10) decades.push(`${y}s`)
  function toggle(d: string) {
    onChange(value.includes(d) ? value.filter(x => x !== d) : [...value, d])
  }
  return (
    <>
      <div className="ic-popover__head">
        <span>Decade</span>
        {value.length > 0 && <button className="ic-linkbtn" onClick={() => onChange([])}>Clear</button>}
      </div>
      <div className="ic-chipgrid">
        {decades.map(d => (
          <button key={d} onClick={() => toggle(d)} className={cx('ic-sqchip', value.includes(d) && 'is-active')}>{d}</button>
        ))}
      </div>
    </>
  )
}

function DecadeFilter(props: DecadeBodyProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)
  return (
    <FilterChip label="Decade" value={props.value.length ? String(props.value.length) : null} active={props.value.length > 0} onClick={() => setOpen(v => !v)} innerRef={ref}>
      {open && <Popover width={300}><DecadeFilterBody {...props} /></Popover>}
    </FilterChip>
  )
}

type GenreBodyProps = { value: string; onChange: (v: string) => void; genres: string[] }
function GenreFilterBody({ value, onChange, genres }: GenreBodyProps) {
  return (
    <>
      <div className="ic-popover__head">
        <span>Genre</span>
        {value && <button className="ic-linkbtn" onClick={() => onChange('')}>Clear</button>}
      </div>
      <div className="ic-chipgrid">
        {genres.map(g => (
          <button key={g} onClick={() => onChange(value === g ? '' : g)} className={cx('ic-sqchip', value === g && 'is-active')}>{g}</button>
        ))}
      </div>
    </>
  )
}

function GenreFilter(props: GenreBodyProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)
  return (
    <FilterChip label="Genre" value={null} active={!!props.value} onClick={() => setOpen(v => !v)} innerRef={ref}>
      {open && <Popover width={360}><GenreFilterBody {...props} /></Popover>}
    </FilterChip>
  )
}

type RatingBodyProps = { value: number | null; onChange: (v: number | null) => void }
function RatingFilterBody({ value, onChange }: RatingBodyProps) {
  const [hover, setHover] = useState<number | null>(null)
  const display = hover != null ? hover : (value ?? 0)
  const fills = [1, 2, 3, 4, 5].map(i => Math.max(0, Math.min(1, display - (i - 1))))
  return (
    <>
      <div className="ic-popover__head">
        <span>Min. Letterboxd rating</span>
        {value != null && <button className="ic-linkbtn" onClick={() => onChange(null)}>Clear</button>}
      </div>
      <div className="ic-stars" onMouseLeave={() => setHover(null)}>
        {fills.map((frac, idx) => {
          const si = idx + 1
          return (
            <span key={si} className="ic-star">
              <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true">
                <path d="M12 2 L14.9 8.63 L22 9.24 L16.54 13.97 L18.18 21 L12 17.27 L5.82 21 L7.46 13.97 L2 9.24 L9.1 8.63 Z" fill="none" stroke="currentColor" strokeWidth="1"/>
              </svg>
              <span className="ic-star__fill" style={{ width: `${frac * 100}%` }}>
                <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true">
                  <path d="M12 2 L14.9 8.63 L22 9.24 L16.54 13.97 L18.18 21 L12 17.27 L5.82 21 L7.46 13.97 L2 9.24 L9.1 8.63 Z" fill="var(--ic-accent)" stroke="var(--ic-accent)" strokeWidth="1"/>
                </svg>
              </span>
              <button className="ic-star__hit ic-star__hit--l" aria-label={`${si - 0.5} stars minimum`}
                onMouseEnter={() => setHover(si - 0.5)} onClick={() => onChange(si - 0.5)} />
              <button className="ic-star__hit ic-star__hit--r" aria-label={`${si} stars minimum`}
                onMouseEnter={() => setHover(si)} onClick={() => onChange(si)} />
            </span>
          )
        })}
        <span className="ic-stars__value">{display.toFixed(1)}</span>
      </div>
    </>
  )
}

function RatingFilter(props: RatingBodyProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)
  return (
    <FilterChip
      label="Rating"
      value={null}
      active={props.value != null}
      onClick={() => setOpen(v => !v)}
      innerRef={ref}
    >
      {open && <Popover width={280}><RatingFilterBody {...props} /></Popover>}
    </FilterChip>
  )
}

type WatchlistBodyProps = { value: string; onChange: (v: string) => void; loading: boolean; error: string | null; onSubmitted?: () => void; autoFocus?: boolean }
function WatchlistFilterBody({ value, onChange, loading, error, onSubmitted, autoFocus }: WatchlistBodyProps) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  function submit() {
    onChange(draft.trim().toLowerCase())
    onSubmitted?.()
  }
  return (
    <>
      <div className="ic-popover__head">
        <span>Letterboxd watchlist</span>
        {value && <button className="ic-linkbtn" onClick={() => { onChange(''); setDraft('') }}>Clear</button>}
      </div>
      <p className="ic-note">Show only films on a Letterboxd user&apos;s watchlist.</p>
      <div className={cx('ic-input-group', loading && 'is-loading')}>
        <input
          type="text"
          placeholder="username"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && submit()}
          autoFocus={autoFocus}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          disabled={loading}
        />
        <button className="ic-btn" onClick={submit} disabled={loading}>
          {loading ? (
            <>
              <span className="ic-spinner" aria-hidden="true" />
              <span>Loading</span>
            </>
          ) : 'Apply'}
        </button>
      </div>
      {value && loading && (
        <p className="ic-note ic-note--loading" style={{ marginTop: 12, marginBottom: 0 }}>
          <span className="ic-spinner" aria-hidden="true" />
          Loading {value}&apos;s watchlist…
        </p>
      )}
      {value && error && <p className="ic-note" style={{ marginTop: 12, marginBottom: 0, color: 'var(--ic-accent-bright)' }}>{error}</p>}
    </>
  )
}

function WatchlistFilter(props: Omit<WatchlistBodyProps, 'onSubmitted' | 'autoFocus'>) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)
  return (
    <FilterChip label="Watchlist" value={!props.value ? null : props.loading ? '…' : props.error ? '!' : null} active={!!props.value} onClick={() => setOpen(v => !v)} innerRef={ref}>
      {open && (
        <Popover width={300}>
          <WatchlistFilterBody {...props} autoFocus onSubmitted={() => setOpen(false)} />
        </Popover>
      )}
    </FilterChip>
  )
}

/* ----- Mobile filter sheet (hidden on desktop via CSS) ----- */
function MobileFilterSheet({
  open, onClose, filters, setFilters,
  availableCounts, genres, watchlistLoading, watchlistError, resultCount,
}: {
  open: boolean
  onClose: () => void
  filters: Filters
  setFilters: React.Dispatch<React.SetStateAction<Filters>>
  availableCounts: Record<string, number>
  genres: string[]
  watchlistLoading: boolean
  watchlistError: string | null
  resultCount: number
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startY: number; startT: number; lastY: number; lastT: number; dy: number; active: boolean }>({
    startY: 0, startT: 0, lastY: 0, lastT: 0, dy: 0, active: false,
  })

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [open, onClose])

  if (!open) return null

  const activeCount = activeFilters(filters).length

  function clearAll() {
    setFilters(prev => ({ ...prev, cinemas: [], genre: '', decades: [], minLb: null, watchlist: '' }))
  }

  function onDragStart(e: React.TouchEvent) {
    const t = e.touches[0]
    const now = performance.now()
    dragRef.current = { startY: t.clientY, startT: now, lastY: t.clientY, lastT: now, dy: 0, active: true }
    const panel = panelRef.current
    if (panel) panel.style.transition = 'none'
  }
  function onDragMove(e: React.TouchEvent) {
    if (!dragRef.current.active) return
    const t = e.touches[0]
    const dy = Math.max(0, t.clientY - dragRef.current.startY)
    dragRef.current.dy = dy
    dragRef.current.lastY = t.clientY
    dragRef.current.lastT = performance.now()
    const panel = panelRef.current
    const backdrop = backdropRef.current
    if (panel) panel.style.transform = `translateY(${dy}px)`
    if (backdrop) backdrop.style.opacity = String(Math.max(0.2, 1 - dy / 400))
  }
  function onDragEnd() {
    if (!dragRef.current.active) return
    dragRef.current.active = false
    const panel = panelRef.current
    const backdrop = backdropRef.current
    const { dy, lastT, startT, startY, lastY } = dragRef.current
    const dt = Math.max(1, lastT - startT)
    const velocity = (lastY - startY) / dt
    const shouldClose = dy > 120 || velocity > 0.6
    if (panel) panel.style.transition = 'transform 200ms ease'
    if (backdrop) backdrop.style.transition = 'opacity 200ms ease'
    if (shouldClose) {
      if (panel) panel.style.transform = 'translateY(100%)'
      if (backdrop) backdrop.style.opacity = '0'
      setTimeout(onClose, 200)
    } else {
      if (panel) panel.style.transform = ''
      if (backdrop) backdrop.style.opacity = ''
    }
  }

  return (
    <div className="ic-mobilesheet" role="dialog" aria-modal="true" aria-label="Filters">
      <div ref={backdropRef} className="ic-mobilesheet__backdrop" onClick={onClose} />
      <div ref={panelRef} className="ic-mobilesheet__panel">
        <header
          className="ic-mobilesheet__head"
          onTouchStart={onDragStart}
          onTouchMove={onDragMove}
          onTouchEnd={onDragEnd}
          onTouchCancel={onDragEnd}
        >
          <span className="ic-mobilesheet__grabber" aria-hidden="true" />
          <div className="ic-mobilesheet__head-left">
            <h2 className="ic-mobilesheet__title">Filters</h2>
            {activeCount > 0 && <button className="ic-linkbtn" onClick={clearAll}>Clear all</button>}
          </div>
          <button className="ic-mobilesheet__close" onClick={onClose} aria-label="Close filters">×</button>
        </header>
        <div className="ic-mobilesheet__body">
          <section className="ic-mobilesheet__section">
            <WatchlistFilterBody
              value={filters.watchlist}
              onChange={(v) => setFilters(prev => ({ ...prev, watchlist: v }))}
              loading={watchlistLoading}
              error={watchlistError}
            />
          </section>
          <section className="ic-mobilesheet__section">
            <CinemaFilterBody
              value={filters.cinemas}
              onChange={(v) => setFilters(prev => ({ ...prev, cinemas: v }))}
              availableCounts={availableCounts}
            />
          </section>
          <section className="ic-mobilesheet__section">
            <RatingFilterBody
              value={filters.minLb}
              onChange={(v) => setFilters(prev => ({ ...prev, minLb: v }))}
            />
          </section>
          <section className="ic-mobilesheet__section">
            <GenreFilterBody
              value={filters.genre}
              onChange={(v) => setFilters(prev => ({ ...prev, genre: v }))}
              genres={genres}
            />
          </section>
          <section className="ic-mobilesheet__section">
            <DecadeFilterBody
              value={filters.decades}
              onChange={(v) => setFilters(prev => ({ ...prev, decades: v }))}
            />
          </section>
        </div>
        <div className="ic-mobilesheet__foot">
          <button className="ic-btn ic-mobilesheet__show" onClick={onClose}>
            {watchlistLoading ? 'Loading watchlist…' : resultCount ? `Show ${plural(resultCount, 'screening')}` : 'No screenings match'}
          </button>
        </div>
      </div>
    </div>
  )
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="ic-search">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <line x1="16.5" y1="16.5" x2="21" y2="21" />
      </svg>
      <input
        type="search"
        value={value}
        placeholder="Search film or director"
        onChange={e => onChange(e.target.value)}
        spellCheck={false}
      />
      {value && <button className="ic-search__clear" aria-label="Clear search" onClick={() => onChange('')}>×</button>}
    </div>
  )
}

function MiniCalendar({ selected, onPick, onClear, onClose }: { selected: string | null; onPick: (d: string) => void; onClear: () => void; onClose?: () => void }) {
  const today = new Date()
  const [month, setMonth] = useState(selected ? new Date(selected + 'T12:00:00Z') : today)
  const y = month.getFullYear()
  const m = month.getMonth()
  const first = new Date(y, m, 1)
  const lead = (first.getDay() + 6) % 7
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const tKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const maxKey = (() => {
    const d = new Date(today)
    d.setDate(d.getDate() + 60)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })()

  const rootRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startY: number; startT: number; lastY: number; lastT: number; dy: number; active: boolean }>({
    startY: 0, startT: 0, lastY: 0, lastT: 0, dy: 0, active: false,
  })
  function onDragStart(e: React.TouchEvent) {
    if (!onClose) return
    const t = e.touches[0]
    const now = performance.now()
    dragRef.current = { startY: t.clientY, startT: now, lastY: t.clientY, lastT: now, dy: 0, active: true }
    const el = rootRef.current
    if (el) el.style.transition = 'none'
  }
  function onDragMove(e: React.TouchEvent) {
    if (!dragRef.current.active) return
    const t = e.touches[0]
    const dy = Math.max(0, t.clientY - dragRef.current.startY)
    dragRef.current.dy = dy
    dragRef.current.lastY = t.clientY
    dragRef.current.lastT = performance.now()
    const el = rootRef.current
    if (el) el.style.transform = `translateY(${dy}px)`
  }
  function onDragEnd() {
    if (!dragRef.current.active) return
    dragRef.current.active = false
    const el = rootRef.current
    const { dy, lastT, startT, startY, lastY } = dragRef.current
    const dt = Math.max(1, lastT - startT)
    const velocity = (lastY - startY) / dt
    const shouldClose = dy > 100 || velocity > 0.6
    if (el) el.style.transition = 'transform 200ms ease'
    if (shouldClose) {
      if (el) el.style.transform = 'translateY(100%)'
      setTimeout(() => onClose?.(), 200)
    } else {
      if (el) el.style.transform = ''
    }
  }

  function cell(d: number) {
    const ymd = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const disabled = ymd < tKey || ymd > maxKey
    const isSel = ymd === selected
    const isToday = ymd === tKey
    return (
      <button
        key={ymd}
        disabled={disabled}
        onClick={() => onPick(ymd)}
        className={cx('ic-cal__day', isSel && 'is-selected', isToday && !isSel && 'is-today')}
      >{d}</button>
    )
  }

  return (
    <div ref={rootRef} className="ic-popover ic-cal">
      <div
        className="ic-cal__swipe"
        onTouchStart={onDragStart}
        onTouchMove={onDragMove}
        onTouchEnd={onDragEnd}
        onTouchCancel={onDragEnd}
        aria-hidden="true"
      >
        <span className="ic-cal__grabber" />
      </div>
      <div className="ic-cal__head">
        <button className="ic-cal__nav" onClick={() => setMonth(new Date(y, m - 1, 1))} aria-label="Previous month">‹</button>
        <div className="ic-cal__title">{month.toLocaleString('en-GB', { month: 'long', year: 'numeric' })}</div>
        <button className="ic-cal__nav" onClick={() => setMonth(new Date(y, m + 1, 1))} aria-label="Next month">›</button>
      </div>
      <div className="ic-cal__dow">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i}>{d}</div>)}</div>
      <div className="ic-cal__grid">
        {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
        {Array.from({ length: daysInMonth }, (_, i) => cell(i + 1))}
      </div>
      {selected && (
        <div className="ic-cal__foot">
          <button className="ic-linkbtn" onClick={onClear}>Clear date</button>
        </div>
      )}
    </div>
  )
}

// The one control for dates: a range, or a single day. While the list covers
// several days it also marks the one being read.
function DateBar({ window: range, customDay, allDates, dayCounts, listedDays, onRange, onDay }: {
  window: Filters['window']
  customDay: string | null
  allDates: boolean
  dayCounts: Record<string, number>
  listedDays: string[]
  onRange: (w: Filters['window']) => void
  onDay: (d: string) => void
}) {
  const today = todayKey()
  const days = Array.from({ length: 31 }, (_, n) => addDaysKey(n))
  if (customDay && !days.includes(customDay)) days.push(customDay)
  const selectedDay = allDates ? null : customDay ?? (range === 'today' ? today : null)
  const selectedRange = allDates || selectedDay ? null : range

  const barRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const calRef = useRef<HTMLDivElement>(null)
  const [showCal, setShowCal] = useState(false)
  useClickOutside(calRef, () => setShowCal(false), showCal)

  const [reading, setReading] = useState<string | null>(null)
  useEffect(() => {
    if (listedDays.length < 2) { setReading(null); return }
    let frame = 0
    const update = () => {
      const line = (barRef.current?.getBoundingClientRect().bottom ?? 0) + 8
      let current = listedDays[0]
      for (const d of listedDays) {
        const el = document.querySelector(`.ic-day[data-day="${d}"]`)
        if (!el || el.getBoundingClientRect().top > line) break
        current = d
      }
      setReading(current)
    }
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [listedDays])

  // Keep the chosen day, or the one being read, in view. The first day listed
  // rests at the start so the ranges stay visible.
  const focusDay = selectedDay ?? (reading === listedDays[0] ? null : reading)
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const el = focusDay ? box.querySelector<HTMLElement>(`[data-date="${focusDay}"]`) : null
    box.scrollTo({ left: el ? el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2 : 0 })
  }, [focusDay])

  return (
    <div ref={barRef} className={cx('ic-dates', showCal && 'is-open')} role="group" aria-label="Dates">
      <div ref={scrollRef} className="ic-dates__scroll">
        {([['week', '7 days'], ['month', '30 days']] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={cx('ic-date', selectedRange === key && 'is-active')}
            aria-pressed={selectedRange === key}
            onClick={() => onRange(key)}
          >
            <span className="ic-date__top">Next</span>
            <span className="ic-date__main">{label}</span>
          </button>
        ))}
        <span className="ic-dates__rule" aria-hidden="true" />
        {days.map((d, i) => {
          const [weekday, day, month] = formatDayShort(d).replace(',', '').split(' ')
          const newMonth = i > 0 && d.slice(0, 7) !== days[i - 1].slice(0, 7)
          const count = dayCounts[d] || 0
          return (
            <button
              key={d}
              type="button"
              data-date={d}
              className={cx('ic-date', d === selectedDay && 'is-active', d === reading && 'is-reading', !count && 'is-empty')}
              aria-pressed={d === selectedDay}
              aria-label={`${d === today ? 'Today' : formatDayShort(d)}, ${plural(count, 'screening')}`}
              onClick={() => (d === today ? onRange('today') : onDay(d))}
            >
              <span className="ic-date__top">{d === today ? 'Today' : weekday}</span>
              <span className="ic-date__main">{day}{newMonth && ` ${month}`}</span>
            </button>
          )
        })}
      </div>
      <div ref={calRef} className="ic-dates__cal">
        <button type="button" onClick={() => setShowCal(v => !v)} aria-expanded={showCal} aria-label="Pick a date from a calendar" className="ic-dates__calbtn">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" />
            <line x1="3" y1="10" x2="21" y2="10" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="16" y1="2" x2="16" y2="6" />
          </svg>
        </button>
        {showCal && (
          <MiniCalendar
            selected={selectedDay}
            onPick={(d) => { if (d === today) onRange('today'); else onDay(d); setShowCal(false) }}
            onClear={() => { onRange('week'); setShowCal(false) }}
            onClose={() => setShowCal(false)}
          />
        )}
      </div>
    </div>
  )
}

/* ----- Film list ----- */
type Group = {
  key: string
  title: string
  year: number | null
  director?: string
  synopsis?: string
  genres: string[]
  letterboxd: number | null
  formats: string[]
  runtime: number | null
  posterPath?: string
  items: Screening[]
}

function FormatBadge({ label }: { label: string }) {
  return <span className={cx('ic-badge', `ic-badge--${label.toLowerCase().replace(/[^a-z0-9]/g, '')}`)}>{label}</span>
}

function ShowTime({ screening: s }: { screening: Screening }) {
  const notes = s.soldOut ? [...formatsOf(s), 'Sold out'] : formatsOf(s)
  const body = (
    <>
      <span className="ic-time-link__time">{formatTime(s.screeningStart)}</span>
      {notes.length > 0 && <span className="ic-time-link__note">{notes.join(' · ')}</span>}
    </>
  )
  const className = cx('ic-time-link', s.soldOut && 'is-soldout', !s.bookingUrl && 'is-unavailable')
  return (
    <span className="ic-show">
      {/* Sold-out shows keep their link: cinemas often release returns */}
      {s.bookingUrl
        ? <a href={s.bookingUrl} target="_blank" rel="noopener noreferrer" className={className}>{body}</a>
        : <span className={className}>{body}</span>}
      <a
        href={`/api/calendar?id=${encodeURIComponent(s.id)}`}
        className="ic-show__cal"
        title="Add to calendar"
        aria-label={`Add the ${formatTime(s.screeningStart)} screening to your calendar`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M21 12V5H3v16h9M3 10h18M8 2v4M16 2v4M18 15v6M15 18h6" />
        </svg>
      </a>
    </span>
  )
}

// Times or days listed on a collapsed row before "+N"
const MAX_ROW_TIMES = 3

function listShort(parts: string[]) {
  const extra = parts.length - MAX_ROW_TIMES
  return parts.slice(0, MAX_ROW_TIMES).join(' · ') + (extra > 0 ? ` +${extra}` : '')
}

function shortDay(d: string, withMonth = false) {
  if (d === todayKey()) return 'Today'
  const [weekday, day, month] = formatDayShort(d).replace(',', '').split(' ')
  return withMonth ? `${weekday} ${day} ${month}` : `${weekday} ${day}`
}

function CinemaLink({ cinema }: { cinema: string }) {
  return (
    <a
      className="ic-showlist__cinema"
      href={CINEMA_MAP_URL[cinema]}
      target="_blank"
      rel="noopener noreferrer"
      title="Open in Google Maps"
    >
      {CINEMA_LABEL[cinema] ?? cinema}
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M12 22s7-7.5 7-13a7 7 0 1 0-14 0c0 5.5 7 13 7 13z" /><circle cx="12" cy="9" r="2.4" />
      </svg>
    </a>
  )
}

function ShowList({ screenings }: { screenings: Screening[] }) {
  const byCinema = new Map<string, Screening[]>()
  for (const s of screenings.slice().sort((a, b) => a.screeningStart.localeCompare(b.screeningStart))) {
    byCinema.set(s.cinema, [...(byCinema.get(s.cinema) || []), s])
  }
  return (
    <ul className="ic-showlist">
      {Array.from(byCinema, ([cinema, arr]) => (
        <li key={cinema} className="ic-showlist__row">
          <CinemaLink cinema={cinema} />
          <span className="ic-showlist__times">{arr.map(s => <ShowTime key={s.id} screening={s} />)}</span>
        </li>
      ))}
    </ul>
  )
}

// `byDate`: the row covers several days, so it lists dates instead of times
function FilmRow({ group, isOpen, onToggle, byDate = false }: { group: Group; isOpen: boolean; onToggle: () => void; byDate?: boolean }) {
  const items = group.items.slice().sort((a, b) => a.screeningStart.localeCompare(b.screeningStart))
  const firstTime = formatTime(items[0].screeningStart)
  const cinemaKeys = Array.from(new Set(items.map(i => i.cinema)))
  const days = Array.from(new Set(items.map(i => dayKeyOf(i.screeningStart))))
  const times = Array.from(new Set(items.map(i => formatTime(i.screeningStart))))
  const allSoldOut = items.every(i => i.soldOut)
  // At one cinema, list the times themselves; otherwise the earliest.
  const timeSummary = cinemaKeys.length > 1 && times.length > 1 ? `from ${firstTime}` : listShort(times)
  const summary = !byDate
    ? timeSummary
    : days.length === 1
      ? `${shortDay(days[0], true)} · ${timeSummary}`
      : listShort(days.map(d => shortDay(d)))
  const placeSummary = cinemaKeys.length > 2 || (byDate && items.length > 1)
    ? `${plural(items.length, 'screening')} · ${cinemaKeys.length === 1 ? CINEMA_SHORT[cinemaKeys[0]] : plural(cinemaKeys.length, 'cinema')}`
    : cinemaKeys.map(k => (cinemaKeys.length === 1 ? CINEMA_LABEL[k] : CINEMA_SHORT[k]) ?? k).join(' · ')

  const posterUrl = group.posterPath ? `https://image.tmdb.org/t/p/w185${group.posterPath}` : null
  const tmdbId = items.find(i => typeof i.tmdbId === 'number')?.tmdbId
  const letterboxdUrl = tmdbId ? `https://letterboxd.com/tmdb/${tmdbId}/` : null
  const drawerId = `film-${group.key.replace(/[^a-zA-Z0-9]+/g, '-')}`

  return (
    <article className={cx('ic-film', isOpen && 'is-open')}>
      <div className="ic-film__head">
        <div
          className="ic-film__poster"
          aria-hidden="true"
          style={posterUrl ? { backgroundImage: `url(${posterUrl})` } : undefined}
        >
          {!posterUrl && <span className="ic-film__poster-ini">{group.title.charAt(0) || '?'}</span>}
        </div>
        <div className="ic-film__main">
          <div className="ic-film__title-row">
            <h3 className="ic-film__title">
              {/* Covers the whole row (see CSS), so links can sit beside it rather than inside */}
              <button type="button" className="ic-film__toggle" onClick={onToggle} aria-expanded={isOpen} aria-controls={isOpen ? drawerId : undefined}>
                {group.title}
              </button>
              {group.year && <span className="ic-film__year">{group.year}</span>}
            </h3>
            {group.formats.length > 0 && (
              <div className="ic-film__badges">
                {group.formats.map(f => <FormatBadge key={f} label={f} />)}
              </div>
            )}
          </div>
          <div className="ic-film__meta">
            {group.director && (
              <a
                href={`https://letterboxd.com/director/${group.director.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="ic-film__director"
              >{group.director}</a>
            )}
            {group.runtime && <span className="ic-film__runtime">{formatRuntime(group.runtime)}</span>}
            {group.genres.length > 0 && (
              <span className="ic-film__genres">{group.genres.slice(0, 3).join(' · ')}</span>
            )}
          </div>
        </div>
        <div className="ic-film__right">
          {group.letterboxd == null
            ? <span className="ic-film__norating" />
            : letterboxdUrl
              ? (
                <a href={letterboxdUrl} target="_blank" rel="noopener noreferrer" className="ic-film__ratinglink" title="View on Letterboxd">
                  <Stars rating={group.letterboxd} />
                </a>
              )
              : <Stars rating={group.letterboxd} />}
          <div className="ic-film__screenings">
            <span className={cx('ic-film__firsttime', allSoldOut && 'is-soldout')}>{summary}</span>
            <span className="ic-film__count">{placeSummary}</span>
            {allSoldOut && <span className="ic-film__soldout">Sold out</span>}
          </div>
          <span className="ic-film__chev" aria-hidden="true">
            <svg width="10" height="6" viewBox="0 0 10 6" fill="none">
              <path d="M0 0L5 6L10 0" stroke="currentColor" strokeWidth="1.2"/>
            </svg>
          </span>
        </div>
      </div>
      {isOpen && (
        <div className="ic-film__drawer" id={drawerId}>
          <div className="ic-film__drawer-inner">
            {group.genres.length > 0 && (
              <div className="ic-film__genres-section">
                <div className="ic-label">Genres</div>
                <p>{group.genres.join(' · ')}</p>
              </div>
            )}
            <div className="ic-film__synopsis">
              <div className="ic-label">Synopsis</div>
              <p>{group.synopsis || 'No synopsis available.'}</p>
              {letterboxdUrl && (
                <a className="ic-film__lb" href={letterboxdUrl} target="_blank" rel="noopener noreferrer">View on Letterboxd</a>
              )}
            </div>
            <div className="ic-film__showtimes">
              <div className="ic-label">Screenings</div>
              {byDate
                ? days.map(d => (
                  <section key={d} className="ic-showday">
                    <h4 className="ic-showday__date">{shortDay(d, true)}</h4>
                    <ShowList screenings={items.filter(i => dayKeyOf(i.screeningStart) === d)} />
                  </section>
                ))
                : <ShowList screenings={items} />}
            </div>
          </div>
        </div>
      )}
    </article>
  )
}

// One group per film, ordered by its next screening. `scope` keeps keys unique
// when a film appears in several lists.
function groupFilms(items: Screening[], scope: string): Group[] {
  const groups = new Map<string, Group>()
  for (const i of items.slice().sort((a, b) => a.screeningStart.localeCompare(b.screeningStart))) {
    const year = yearFromItem(i)
    const title = displayTitle(i.filmTitle)
    const director = directorOf(i)
    const key = typeof i.tmdbId === 'number'
      ? `tmdb:${i.tmdbId}`
      : director
        ? `d:${director.toLowerCase()}|t:${title.toLowerCase()}`
        : `t:${title.toLowerCase()}`
    const g = groups.get(key)
    if (!g) {
      groups.set(key, {
        key: `${scope}|${key}`,
        title,
        year,
        director,
        synopsis: i.synopsis,
        genres: i.genres || [],
        letterboxd: i.letterboxdRating ?? null,
        formats: formatsOf(i),
        runtime: runtimeOf(i),
        posterPath: i.posterPath,
        items: [i],
      })
      continue
    }
    if (!g.synopsis && i.synopsis) g.synopsis = i.synopsis
    if (!g.director && director) g.director = director
    if (year != null && (g.year == null || year < g.year)) g.year = year
    if (g.genres.length === 0 && i.genres && i.genres.length) g.genres = i.genres
    if (g.letterboxd == null && i.letterboxdRating != null) g.letterboxd = i.letterboxdRating
    if (g.runtime == null) g.runtime = runtimeOf(i)
    if (!g.posterPath && i.posterPath) g.posterPath = i.posterPath
    for (const f of formatsOf(i)) if (!g.formats.includes(f)) g.formats.push(f)
    if (title.length < g.title.length) g.title = title
    g.items.push(i)
  }
  return Array.from(groups.values()).sort((a, b) =>
    a.items[0].screeningStart.localeCompare(b.items[0].screeningStart) || a.title.localeCompare(b.title)
  )
}

function groupByDay(items: Screening[]): [string, Group[]][] {
  const perDay = new Map<string, Screening[]>()
  for (const i of items) {
    const dk = dayKeyOf(i.screeningStart)
    const arr = perDay.get(dk)
    if (arr) arr.push(i)
    else perDay.set(dk, [i])
  }
  return Array.from(perDay, ([dk, arr]): [string, Group[]] => [dk, groupFilms(arr, dk)])
    .sort(([a], [b]) => a.localeCompare(b))
}

function DaySection({ dayKey: dk, groups, openKey, onToggle }: {
  dayKey: string
  groups: Group[]
  openKey: string | null
  onToggle: (k: string) => void
}) {
  const isToday = dk === todayKey()
  const totalScreenings = groups.reduce((a, g) => a + g.items.length, 0)

  const [y, m, d] = dk.split('-').map(Number)
  const dObj = new Date(Date.UTC(y, m - 1, d, 12))
  const weekday = dObj.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
  const monthStr = dObj.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })

  return (
    <section className="ic-day" data-day={dk}>
      <header className="ic-day__head">
        <div className="ic-day__marker">
          <h2 className="ic-day__date">{d} {monthStr}</h2>
          <span className="ic-day__weekday">{isToday ? 'Today' : weekday}</span>
        </div>
        <div />
        <div className="ic-day__stats">
          <span>{plural(groups.length, 'film')}</span>
          <span className="ic-day__dot">·</span>
          <span>{plural(totalScreenings, 'screening')}</span>
        </div>
      </header>
      <div className="ic-day__list">
        {groups.map(g => (
          <FilmRow key={g.key} group={g} isOpen={openKey === g.key} onToggle={() => onToggle(g.key)} />
        ))}
      </div>
    </section>
  )
}

function FilmList({ view, days, films }: { view: Filters['view']; days: [string, Group[]][]; films: Group[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null)
  const toggle = (k: string) => setOpenKey(prev => (prev === k ? null : k))

  if (view === 'film') {
    return (
      <section className="ic-list">
        <h2 className="ic-sr">Films</h2>
        {films.map(g => (
          <FilmRow key={g.key} group={g} byDate={days.length > 1} isOpen={openKey === g.key} onToggle={() => toggle(g.key)} />
        ))}
      </section>
    )
  }
  return (
    <div className="ic-list">
      {days.map(([dk, groups]) => (
        <DaySection key={dk} dayKey={dk} groups={groups} openKey={openKey} onToggle={toggle} />
      ))}
    </div>
  )
}

function EmptyState({ options, onPick, onClearAll }: {
  options: { label: string; next: Filters; count: number }[]
  onPick: (f: Filters) => void
  onClearAll: () => void
}) {
  return (
    <div className="ic-empty">
      <h2 className="ic-empty__title">No screenings match.</h2>
      {options.length > 0 ? (
        <ul className="ic-empty__options">
          {options.map(o => (
            <li key={o.label}>
              <button type="button" className="ic-empty__option" onClick={() => onPick(o.next)}>
                <span>{o.label}</span>
                <span className="ic-empty__count">{plural(o.count, 'screening')}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <button type="button" className="ic-linkbtn" onClick={onClearAll}>Start again with no filters</button>
      )}
    </div>
  )
}

/* ----- Root App ----- */
// `query` is the page's query string, so a shared link renders filtered on the server
export default function RedesignApp({ items, query = '' }: { items: Screening[]; query?: string }) {
  const linked = useMemo(() => filtersFromQuery(new URLSearchParams(query)), [query])
  const genres = useMemo(() => {
    const s = new Set<string>()
    items.forEach(i => (i.genres || []).forEach(g => s.add(g)))
    return Array.from(s).sort()
  }, [items])

  const [f, setF] = useState<Filters>(linked ?? DEFAULT_FILTERS)
  // Filters as loaded. Nothing is saved until they change, so the defaults
  // can't overwrite saved filters, and nor can opening someone's link.
  const [loaded, setLoaded] = useState<Filters | null>(linked)

  useEffect(() => {
    if (linked) return
    let next: Filters = { ...DEFAULT_FILTERS }
    try {
      const saved = JSON.parse(localStorage.getItem('ic-filters-v1') || '{}')
      next = {
        ...next,
        q: saved.q || '',
        window: saved.window || 'week',
        // A saved day that has since passed would leave the page empty
        customDay: saved.customDay && saved.customDay >= todayKey() ? saved.customDay : null,
        cinemas: saved.cinemas || [],
        genre: saved.genre || '',
        decades: saved.decades || [],
        minLb: saved.minLb ?? null,
        watchlist: saved.watchlist || '',
        view: saved.view === 'film' ? 'film' : 'day',
      }
    } catch {}
    setF(next)
    setLoaded(next)
  }, [linked])

  useEffect(() => {
    if (!loaded) return
    if (f !== loaded) {
      try { localStorage.setItem('ic-filters-v1', JSON.stringify(f)) } catch {}
    }
    // Delayed because Safari rejects rapid history updates while typing
    const t = setTimeout(() => {
      const url = new URL(window.location.href)
      for (const k of FILTER_PARAMS) url.searchParams.delete(k)
      for (const [k, v] of Object.entries(filtersToQuery(f))) url.searchParams.set(k, v)
      url.search = url.searchParams.toString().replace(/%2C/g, ',')
      if (url.href !== window.location.href) {
        // Called from the prototype because Google Analytics replaces
        // history.replaceState and reports every address it is given
        try { History.prototype.replaceState.call(window.history, window.history.state, '', url) } catch {}
      }
    }, 300)
    return () => clearTimeout(t)
  }, [f, loaded])

  const [watchlistIds, setWatchlistIds] = useState<Set<number> | null>(null)
  const [watchlistLoading, setWatchlistLoading] = useState(false)
  const [watchlistError, setWatchlistError] = useState<string | null>(null)

  useEffect(() => {
    const u = f.watchlist.trim().toLowerCase()
    setWatchlistError(null)
    if (!u) { setWatchlistIds(null); return }
    const storageKey = `lb_watchlist_${u}`
    try {
      const raw = sessionStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && Array.isArray(parsed.ids)) {
          setWatchlistIds(new Set(parsed.ids))
          return
        }
      }
    } catch {}
    setWatchlistLoading(true)
    let cancel = false
    fetch(`/api/letterboxd/watchlist?username=${encodeURIComponent(u)}`, { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          throw new Error(text.slice(0, 200) || `Request failed (${res.status})`)
        }
        return res.json()
      })
      .then((data: any) => {
        if (cancel) return
        const ids: number[] = Array.isArray(data?.ids) ? data.ids : []
        setWatchlistIds(new Set(ids))
        try {
          sessionStorage.setItem(storageKey, JSON.stringify({ username: u, ids, fetchedAt: Date.now() }))
        } catch {}
      })
      .catch((err: any) => {
        if (cancel) return
        setWatchlistError(err?.message || 'Failed to load watchlist')
        setWatchlistIds(null)
      })
      .finally(() => { if (!cancel) setWatchlistLoading(false) })
    return () => { cancel = true }
  }, [f.watchlist])

  const filtered = useMemo(() => applyFilters(items, f, watchlistIds), [items, f, watchlistIds])
  const days = useMemo(() => groupByDay(filtered), [filtered])
  const films = useMemo(() => groupFilms(filtered, 'all'), [filtered])
  // Empty unless the list is split by day, when the date bar follows scrolling
  const listedDays = useMemo(() => (f.view === 'day' ? days.map(([dk]) => dk) : []), [days, f.view])

  const dayCounts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const i of applyNonDateFilters(items, f, watchlistIds)) {
      const dk = dayKeyOf(i.screeningStart)
      m[dk] = (m[dk] || 0) + 1
    }
    return m
  }, [items, f, watchlistIds])

  const cinemaCounts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const i of applyFilters(items, { ...f, cinemas: [] }, watchlistIds)) m[i.cinema] = (m[i.cinema] || 0) + 1
    return m
  }, [items, f, watchlistIds])

  const searchingAll = isSearchingAllDates(f)
  const chips = activeFilters(f)

  // Changing the dates or the view from further down the page starts at the top
  // of the new list
  const mainRef = useRef<HTMLElement>(null)
  function showFromTop(change: (f: Filters) => Filters) {
    setF(change)
    requestAnimationFrame(() => {
      const main = mainRef.current
      const header = document.querySelector<HTMLElement>('.ic-header')
      if (!main || !header) return
      const top = main.getBoundingClientRect().top + window.scrollY - header.offsetHeight
      if (window.scrollY > top) window.scrollTo({ top, behavior: 'instant' })
    })
  }

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  function clearAll() {
    setF(prev => ({ ...prev, q: '', cinemas: [], genre: '', decades: [], minLb: null, watchlist: '' }))
  }

  return (
    <div className="ic-app">
      <header className="ic-header">
        <div className="ic-header__inner">
          <h1 className="ic-wordmark__title"><a href="/" className="ic-wordmark">Indie Cinemas London</a></h1>
          <nav className="ic-nav">
            <a
              href="mailto:hello@indiecinemas.london"
              className="ic-nav__contact"
              aria-label="Email hello@indiecinemas.london"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" />
                <path d="M3 7l9 6 9-6" />
              </svg>
            </a>
          </nav>
        </div>
      </header>

      <section className="ic-toolbar" aria-label="Search and filters">
        <div className="ic-toolbar__inner">
          <div className="ic-toolbar__filters">
            <CinemaFilter
              value={f.cinemas}
              onChange={(v) => setF(prev => ({ ...prev, cinemas: v }))}
              availableCounts={cinemaCounts}
            />
            <GenreFilter
              value={f.genre}
              onChange={(v) => setF(prev => ({ ...prev, genre: v }))}
              genres={genres}
            />
            <DecadeFilter
              value={f.decades}
              onChange={(v) => setF(prev => ({ ...prev, decades: v }))}
            />
            <RatingFilter
              value={f.minLb}
              onChange={(v) => setF(prev => ({ ...prev, minLb: v }))}
            />
            <WatchlistFilter
              value={f.watchlist}
              onChange={(v) => setF(prev => ({ ...prev, watchlist: v }))}
              loading={watchlistLoading}
              error={watchlistError}
            />
          </div>
          <SearchBox value={f.q} onChange={(q) => setF(prev => ({
            ...prev,
            q,
            // A new search starts across all dates
            searchAllDates: prev.q.trim() ? prev.searchAllDates : true,
          }))} />
        </div>
      </section>

      <MobileFilterSheet
        open={mobileFiltersOpen}
        onClose={() => setMobileFiltersOpen(false)}
        filters={f}
        setFilters={setF}
        availableCounts={cinemaCounts}
        genres={genres}
        watchlistLoading={watchlistLoading}
        watchlistError={watchlistError}
        resultCount={filtered.length}
      />

      <main ref={mainRef} className="ic-main">
        <DateBar
          window={f.window}
          customDay={f.customDay}
          allDates={searchingAll}
          dayCounts={dayCounts}
          listedDays={listedDays}
          onRange={(w) => showFromTop(prev => ({ ...prev, window: w, customDay: null, searchAllDates: false }))}
          onDay={(d) => showFromTop(prev => ({ ...prev, customDay: d, searchAllDates: false }))}
        />
        <div className="ic-results">
          <p className="ic-results__count" role="status">
            {plural(films.length, 'film')} · {plural(filtered.length, 'screening')}
            {searchingAll && <span> on every upcoming date</span>}
          </p>
          <div className="ic-viewswitch" role="group" aria-label="Arrange the list">
            {([['day', 'By day'], ['film', 'By film']] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={f.view === key}
                className={cx('ic-viewswitch__btn', f.view === key && 'is-active')}
                onClick={() => showFromTop(prev => ({ ...prev, view: key }))}
              >{label}</button>
            ))}
          </div>
          {chips.length > 0 && (
            <div className="ic-results__chips">
              {chips.map(c => (
                <button key={c.key} type="button" className="ic-active" onClick={() => setF(c.remove)} aria-label={`Remove filter: ${c.label}`}>
                  {c.label}<span aria-hidden="true">×</span>
                </button>
              ))}
              {chips.length > 1 && <button type="button" className="ic-linkbtn" onClick={clearAll}>Clear all</button>}
            </div>
          )}
        </div>
        {filtered.length === 0
          ? <EmptyState options={waysOut(items, f, watchlistIds)} onPick={setF} onClearAll={clearAll} />
          : <FilmList view={f.view} days={days} films={films} />}
      </main>

      <button
        type="button"
        className={cx('ic-mobilefilter-fab', chips.length > 0 && 'is-active')}
        onClick={() => setMobileFiltersOpen(true)}
        aria-label={chips.length > 0 ? 'Open filters (active)' : 'Open filters'}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <line x1="4" y1="6" x2="20" y2="6" />
          <circle cx="15" cy="6" r="2.2" fill="var(--_fab-bg)" />
          <line x1="4" y1="12" x2="20" y2="12" />
          <circle cx="9" cy="12" r="2.2" fill="var(--_fab-bg)" />
          <line x1="4" y1="18" x2="20" y2="18" />
          <circle cx="17" cy="18" r="2.2" fill="var(--_fab-bg)" />
        </svg>
      </button>

      <footer className="ic-footer">
        <div className="ic-footer__inner">
          <div>Indie Cinemas London — independent listings, updated daily.</div>
          <div className="ic-footer__cinemas">
            {CINEMAS.map(c => <span key={c.key}>{c.label}</span>)}
          </div>
        </div>
      </footer>
    </div>
  )
}
