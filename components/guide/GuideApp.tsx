'use client'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CinemaKey, Screening } from '@/types'
import { CINEMAS } from '@/lib/cinemas'
import {
  DEFAULT_FILTERS, FILTER_PARAMS, activeFilters, addDays, applyNonDateFilters, byTitle, dayNumber, dayOf, filtersFromQuery,
  filtersToQuery, formatsOf, groupByBand, groupByDay, groupFilms, loadFilters, longDay, monthName, plural, saveFilters, shortDay,
  showsEveryDate, timeOf, todayKey, waysOut, weekday,
} from '@/lib/guide'
import type { Film, Filters, WatchlistIds } from '@/lib/guide'
import { LETTERS, Letter } from './letters'
import FilmSheet from './FilmSheet'
import FiltersPanel from './FiltersPanel'
import DatePicker from './DatePicker'
import FilmDates from './FilmDates'
import { Cross, Rating, cx, filmFacts, isPhoneLayout, useBackButton } from './bits'

const EMAIL = 'hello@indiecinemas.london'

/* ----- Watchlist ----- */

function useWatchlist(username: string) {
  const [state, setState] = useState<{ ids: WatchlistIds; loading: boolean; error: string | null }>({ ids: null, loading: false, error: null })
  useEffect(() => {
    if (!username) { setState({ ids: null, loading: false, error: null }); return }
    const key = `lb_watchlist_${username}`
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
      if (Array.isArray(saved?.ids)) { setState({ ids: new Set(saved.ids), loading: false, error: null }); return }
    } catch {}
    setState({ ids: null, loading: true, error: null })
    let cancelled = false
    fetch(`/api/letterboxd/watchlist?username=${encodeURIComponent(username)}`, { cache: 'no-store' })
      .then(async res => {
        const data = await res.json().catch(() => null)
        if (!res.ok) throw new Error(data?.error || 'Couldn’t load that watchlist. Try again in a minute.')
        const ids: number[] = Array.isArray(data?.ids) ? data.ids : []
        try { sessionStorage.setItem(key, JSON.stringify({ ids })) } catch {}
        if (!cancelled) setState({ ids: new Set(ids), loading: false, error: null })
      })
      .catch(err => { if (!cancelled) setState({ ids: null, loading: false, error: err?.message || 'Couldn’t load that watchlist.' }) })
    return () => { cancelled = true }
  }, [username])
  return state
}

/* ----- One day, by time ----- */

function Title({ screening: s, film }: { screening: Screening; film: Film }) {
  return (
    <>
      <span className="tl-entry__title">{film.title}</span>
      {formatsOf(s).map(x => <React.Fragment key={x}> <span className="tl-entry__format">({x})</span></React.Fragment>)}
      {s.soldOut && <span className="tl-sr"> (sold out)</span>}
    </>
  )
}

// A wide screen gives each cinema its own column. A narrow one lists the films
// in time order with the cinema's name. CSS shows one or the other.
function ByTime({ items, filmOf, onOpen }: { items: Screening[]; filmOf: (s: Screening) => Film; onOpen: (key: string) => void }) {
  return (
    <>
      {groupByBand(items).map(([label, screenings]) => (
        <section key={label} className="tl-band tl-grid">
          <h2 className="tl-band__title">{label}</h2>
          <div className="tl-cells">
            {LETTERS.map(l => (
              <div key={l.cinema} className="tl-cell">
                {screenings.filter(s => s.cinema === l.cinema).map(s => (
                  <button key={s.id} type="button" className={cx('tl-entry', s.soldOut && 'is-soldout')} onClick={() => onOpen(filmOf(s).key)}>
                    <span className="tl-entry__time">{timeOf(s)}</span>
                    <Title screening={s} film={filmOf(s)} />
                  </button>
                ))}
              </div>
            ))}
          </div>
          <ul className="tl-list">
            {Array.from(new Set(screenings.map(timeOf))).map(time => (
              <li key={time}>
                <span className="tl-list__time">{time}</span>
                {screenings.filter(s => timeOf(s) === time).map(s => (
                  <button key={s.id} type="button" className={cx('tl-line', s.soldOut && 'is-soldout')} onClick={() => onOpen(filmOf(s).key)}>
                    <span><Title screening={s} film={filmOf(s)} /></span>
                    <span className="tl-line__cinema">{LETTERS.find(l => l.cinema === s.cinema)?.name}</span>
                  </button>
                ))}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

/* ----- One day, by film ----- */

function ByFilm({ items, filmOf, onOpen }: { items: Screening[]; filmOf: (s: Screening) => Film; onOpen: (key: string) => void }) {
  const films = new Map<string, { film: Film; here: Screening[] }>()
  for (const s of items) {
    const film = filmOf(s)
    const entry = films.get(film.key)
    if (entry) entry.here.push(s)
    else films.set(film.key, { film, here: [s] })
  }
  return (
    <ul className="tl-films">
      {Array.from(films.values()).sort((a, b) => byTitle(a.film, b.film)).map(({ film, here }) => (
        <li key={film.key} className="tl-film tl-grid">
          <div className="tl-film__head">
            <h2 className="tl-film__title"><button type="button" onClick={() => onOpen(film.key)}>{film.title}</button></h2>
            <p className="tl-film__facts">{filmFacts(film)}{film.letterboxd != null && <> <Rating value={film.letterboxd} /></>}</p>
          </div>
          <div className="tl-cells">
            {LETTERS.map(l => {
              const shows = here.filter(s => s.cinema === l.cinema)
              return (
                <div key={l.cinema} className={cx('tl-cell', !shows.length && 'is-empty')}>
                  <span className="tl-cell__name">{l.name}</span>
                  {shows.map(s => {
                    const formats = formatsOf(s)
                    return (
                      <span key={s.id} className={cx('tl-when', s.soldOut && 'is-soldout')}>
                        <span className="tl-when__time">{timeOf(s)}</span>
                        {s.soldOut && <span className="tl-sr"> sold out</span>}
                        {formats.length > 0 && <span className="tl-when__format">{formats.join(', ')}</span>}
                      </span>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </li>
      ))}
    </ul>
  )
}

/* ----- Every date, for a search or a watchlist ----- */

const PAGE = 30

function EveryDate({ items, filmOf, onOpen }: { items: Screening[]; filmOf: (s: Screening) => Film; onOpen: (key: string) => void }) {
  // A few hundred films is slow to draw while typing a search
  const [limit, setLimit] = useState(PAGE)
  const films = new Map<string, { film: Film; here: Screening[] }>()
  for (const s of items.slice().sort((a, b) => a.screeningStart.localeCompare(b.screeningStart))) {
    const film = filmOf(s)
    const entry = films.get(film.key)
    if (entry) entry.here.push(s)
    else films.set(film.key, { film, here: [s] })
  }
  return (
    <>
      {Array.from(films.values()).slice(0, limit).map(({ film, here }) => (
        <section key={film.key} className="tl-listed">
          <div className="tl-listed__head">
            <h2 className="tl-listed__title"><button type="button" onClick={() => onOpen(film.key)}>{film.title}</button></h2>
            <p className="tl-film__facts">{filmFacts(film)}{film.letterboxd != null && <> <Rating value={film.letterboxd} /></>}</p>
          </div>
          <FilmDates screenings={here} letters={LETTERS} />
        </section>
      ))}
      {films.size > limit && <button type="button" className="tl-more" onClick={() => setLimit(n => n + PAGE)}>Show {Math.min(PAGE, films.size - limit)} more films</button>}
    </>
  )
}

/* ----- Page ----- */

// `query` is the page's query string, so a shared link renders filtered on the server
export default function GuideApp({ items, query = '' }: { items: Screening[]; query?: string }) {
  const linked = useMemo(() => filtersFromQuery(new URLSearchParams(query)), [query])
  const [f, setF] = useState<Filters>(linked ?? DEFAULT_FILTERS)
  // Filters as loaded. Nothing is saved until they change, so the defaults
  // can't overwrite saved filters, and nor can opening someone's link.
  const [loaded, setLoaded] = useState<Filters | null>(linked)
  useEffect(() => {
    if (linked) return
    const saved = loadFilters()
    setF(saved)
    setLoaded(saved)
  }, [linked])

  const [openFilm, setOpenFilm] = useState<string | null>(null)
  const [panel, setPanel] = useState<'filters' | 'date' | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const closePanel = useCallback(() => setPanel(null), [])
  const closeFilm = useCallback(() => setOpenFilm(null), [])
  // Both cover the whole screen on a phone, where people leave with the back button
  useBackButton(openFilm !== null, closeFilm)
  useBackButton(panel !== null && isPhoneLayout(), closePanel)

  const covered = openFilm !== null || panel !== null
  useEffect(() => {
    if (!loaded) return
    if (f !== loaded) saveFilters(f)
    // While something is open on top, the address belongs to the history entry
    // that closing it will leave
    if (covered) return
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
  }, [f, loaded, covered])

  const watchlist = useWatchlist(f.watchlist.trim().toLowerCase())
  const films = useMemo(() => groupFilms(items), [items])
  const filmById = useMemo(() => {
    const m = new Map<string, Film>()
    for (const film of films) for (const s of film.screenings) m.set(s.id, film)
    return m
  }, [films])
  const filmOf = useCallback((s: Screening) => filmById.get(s.id)!, [filmById])
  const genres = useMemo(() => Array.from(new Set(items.flatMap(i => i.genres || []))).sort(), [items])

  const today = todayKey()
  const matching = useMemo(() => applyNonDateFilters(items, f, watchlist.ids), [items, f, watchlist.ids])
  const dayCounts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const i of matching) m[dayOf(i)] = (m[dayOf(i)] || 0) + 1
    return m
  }, [matching])
  const lastDay = useMemo(() => items.reduce((d, i) => (dayOf(i) > d ? dayOf(i) : d), today), [items, today])
  // Late in the evening today may have nothing left
  const firstDay = useMemo(() => items.map(dayOf).sort()[0] ?? today, [items, today])

  const everyDate = showsEveryDate(f, watchlist.ids)
  const day = f.day ?? firstDay
  const shown = useMemo(() => (everyDate ? matching : matching.filter(i => dayOf(i) === day)), [matching, everyDate, day])

  // How many each cinema would show, whichever cinemas are chosen
  const cinemaCounts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const i of applyNonDateFilters(items, { ...f, cinemas: [] }, watchlist.ids)) {
      if (everyDate || dayOf(i) === day) m[i.cinema] = (m[i.cinema] || 0) + 1
    }
    return m
  }, [items, f, watchlist.ids, everyDate, day])

  // A letter goes pale when there is nothing to read under it
  const isLive = (c: CinemaKey) => (f.cinemas.length ? f.cinemas.includes(c) : !!cinemaCounts[c])

  function change(next: (f: Filters) => Filters) {
    setF(next)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  const pickDay = (d: string) => change(p => ({ ...p, day: d === firstDay ? null : d, allDates: false }))
  const toggleCinema = (c: CinemaKey) => setF(p => ({ ...p, cinemas: p.cinemas.includes(c) ? p.cinemas.filter(x => x !== c) : [...p.cinemas, c] }))
  const clearAll = () => setF(p => ({ ...DEFAULT_FILTERS, view: p.view, day: p.day }))
  const setSearch = (q: string) => setF(p => ({
    ...p,
    q,
    // A new search starts across all dates, and ends where it began
    allDates: q.trim() ? (p.q.trim() ? p.allDates : true) : p.watchlist !== '',
  }))

  const chips = activeFilters(f)
  const searching = searchOpen || f.q !== ''
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (searchOpen) searchRef.current?.focus() }, [searchOpen])

  const week = Array.from({ length: 7 }, (_, n) => addDays(today, n))
  const farDay = !everyDate && !week.includes(day) ? day : null
  const film = openFilm ? films.find(x => x.key === openFilm) ?? null : null

  return (
    <div className="tl">
      <a href="/" className="tl-wordmark" aria-label="Indie Cinemas London">
        {LETTERS.map(l => <Letter key={l.cinema} letter={l} className={cx('tl-letter', !isLive(l.cinema) && 'is-pale')} />)}
      </a>

      <div className="tl-controls">
        <div className="tl-days" role="group" aria-label="Dates">
          {week.map(d => (
            <button key={d} type="button" className="tl-tab tl-day" aria-pressed={!everyDate && d === day} disabled={!dayCounts[d] && d !== day}
              aria-label={`${d === today ? 'Today' : shortDay(d)}, ${plural(dayCounts[d] || 0, 'screening')}`} onClick={() => pickDay(d)}>
              <span>{d === today ? 'Today' : weekday(d)}</span> <span className={cx(d === today && 'tl-day__today')}>{dayNumber(d)}</span>
            </button>
          ))}
          <div className="tl-pick">
            <button type="button" className="tl-tab tl-day" aria-pressed={farDay !== null} aria-expanded={panel === 'date'} onClick={() => setPanel(p => (p === 'date' ? null : 'date'))}>
              {farDay ? <><span>{weekday(farDay)}</span> <span>{dayNumber(farDay)} {monthName(farDay)}</span></> : <><span>Pick</span> <span>a date</span></>}
            </button>
            {panel === 'date' && (
              <DatePicker day={everyDate ? null : day} today={today} lastDay={lastDay} counts={dayCounts} onClose={closePanel}
                onPick={d => { closePanel(); pickDay(d) }} />
            )}
          </div>
        </div>
        <div className="tl-tools">
          <div className="tl-views" role="group" aria-label="List by">
            <span className="tl-views__label" aria-hidden="true">List by</span>
            {(['time', 'film'] as const).map(v => (
              <button key={v} type="button" className="tl-tab" aria-pressed={!everyDate && f.view === v} disabled={everyDate} onClick={() => change(p => ({ ...p, view: v }))}>
                {v === 'time' ? 'Time' : 'Film'}
              </button>
            ))}
          </div>
          <button type="button" className="tl-tab" aria-expanded={panel === 'filters'} onClick={() => setPanel(p => (p === 'filters' ? null : 'filters'))}>
            Filters{chips.length > 0 && <span className="tl-tab__count">{chips.length}</span>}
          </button>
          <button type="button" className="tl-tab" aria-expanded={searching}
            onClick={() => { if (searching && !f.q) setSearchOpen(false); else { setSearchOpen(true); searchRef.current?.focus() } }}>Search</button>
          <a className="tl-tab tl-contact" href={`mailto:${EMAIL}`}>Contact</a>
        </div>
      </div>

      {panel === 'filters' && (
        <FiltersPanel filters={f} setFilters={setF} genres={genres} cinemaCounts={cinemaCounts} loading={watchlist.loading} error={watchlist.error}
          count={shown.length} onClose={closePanel} onClear={clearAll} email={EMAIL} />
      )}

      {searching && (
        <div className="tl-search">
          <input ref={searchRef} type="search" value={f.q} placeholder="Film or director" aria-label="Search film or director" spellCheck={false}
            enterKeyHint="search" onChange={e => setSearch(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') { setSearch(''); setSearchOpen(false) }
            }} />
          <button type="button" aria-label="Close search" onClick={() => { setSearch(''); setSearchOpen(false) }}><Cross size={18} /></button>
        </div>
      )}

      <header className="tl-head tl-grid">
        <div className="tl-head__corner">
          <h1>{everyDate ? 'Every date' : <><span>{weekday(day, 'long')}</span> <span>{dayNumber(day)} {monthName(day, 'long')}</span></>}</h1>
          <p role="status" className={cx(!watchlist.loading && 'tl-sr')}>{watchlist.loading ? 'Loading watchlist' : plural(shown.length, 'screening')}</p>
        </div>
        <div className="tl-cells">
          {LETTERS.map(l => (
            <button key={l.cinema} type="button" className={cx('tl-cinema', !isLive(l.cinema) && 'is-pale')} aria-pressed={f.cinemas.includes(l.cinema)}
              aria-label={`${l.name}, ${plural(cinemaCounts[l.cinema] || 0, 'screening')}`} onClick={() => toggleCinema(l.cinema)}>
              <Letter letter={l} className="tl-letter" />
              <span className="tl-cinema__name">{l.lines.map(x => <span key={x}>{x}</span>)}</span>
            </button>
          ))}
        </div>
      </header>

      {chips.length > 0 && (
        <div className="tl-chips">
          {chips.map(c => (
            <button key={c.key} type="button" className={cx('tl-chip', c.key.startsWith('cinema-') && 'tl-chip--cinema')} aria-label={`Remove filter: ${c.label}`} onClick={() => setF(c.remove)}>
              {c.label}<Cross size={10} />
            </button>
          ))}
          {f.cinemas.length > 0 && <button type="button" className="tl-link tl-allcinemas" onClick={() => setF(p => ({ ...p, cinemas: [] }))}>Show all 12 cinemas</button>}
          {chips.length > 1 && <button type="button" className={cx('tl-link tl-clearall', chips.length === f.cinemas.length && 'is-extra')} onClick={clearAll}>Clear all</button>}
          {watchlist.error && <p role="alert" className="tl-chips__error">{watchlist.error}</p>}
        </div>
      )}

      <main className="tl-main" lang="en-GB">
        {items.length === 0
          ? <div className="tl-none"><h2>The listings didn’t load</h2><a className="tl-none__way" href="/"><span>Try again</span></a></div>
          : shown.length === 0
          ? <NoMatch options={waysOut(items, f, watchlist.ids, everyDate ? null : day)} onPick={next => change(() => next)} onClear={clearAll} />
          : everyDate
            ? <EveryDate items={shown} filmOf={filmOf} onOpen={setOpenFilm} />
            : f.view === 'film'
              ? <ByFilm items={shown} filmOf={filmOf} onOpen={setOpenFilm} />
              : <ByTime items={shown} filmOf={filmOf} onOpen={setOpenFilm} />}
      </main>

      {film && <FilmSheet film={film} onClose={closeFilm} />}
    </div>
  )
}

function NoMatch({ options, onPick, onClear }: { options: { label: string; next: Filters; count: number }[]; onPick: (f: Filters) => void; onClear: () => void }) {
  return (
    <div className="tl-none">
      <h2>No screenings match</h2>
      {options.map(o => (
        <button key={o.label} type="button" className="tl-none__way" onClick={() => onPick(o.next)}>
          <span>{o.label}</span><span>{plural(o.count, 'screening')}</span>
        </button>
      ))}
      {options.length === 0 && <button type="button" className="tl-none__way" onClick={onClear}><span>Start again with no filters</span></button>}
    </div>
  )
}
