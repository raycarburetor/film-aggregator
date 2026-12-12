'use client'
import { useEffect, useRef, useState } from 'react'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import type { CinemaKey } from '@/types'
import { plural } from '@/lib/guide'
import type { Filters } from '@/lib/guide'
import { LETTERS, Letter } from './letters'
import { Cross, Star, cx } from './bits'

function Section({ title, className, onClear, children }: { title: string; className?: string; onClear?: () => void; children: ReactNode }) {
  return (
    <section className={cx('tl-filter', className)}>
      <div className="tl-filter__head">
        <h3>{title}</h3>
        {onClear && <button type="button" className="tl-link" aria-label={`Clear ${title.toLowerCase()}`} onClick={onClear}>Clear</button>}
      </div>
      {children}
    </section>
  )
}

const DECADES = (() => {
  const out: string[] = []
  for (let y = Math.floor(new Date().getFullYear() / 10) * 10; y >= 1920; y -= 10) out.push(`${y}s`)
  return out
})()

const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter(y => y !== x) : [...list, x])

export default function FiltersPanel({ filters: f, setFilters, genres, cinemaCounts, loading, error, count, onClose, onClear, email }: {
  filters: Filters
  setFilters: Dispatch<SetStateAction<Filters>>
  genres: string[]
  cinemaCounts: Record<string, number>
  loading: boolean
  error: string | null
  count: number
  onClose: () => void
  onClear: () => void
  email: string
}) {
  const set = (change: Partial<Filters>) => setFilters(p => ({ ...p, ...change }))
  const [hover, setHover] = useState<number | null>(null)
  const [name, setName] = useState(f.watchlist)
  useEffect(() => setName(f.watchlist), [f.watchlist])
  // A watchlist is for planning ahead, so it starts across every date
  const setWatchlist = (w: string) => set({ watchlist: w, allDates: w ? true : f.q.trim() !== '' && f.allDates })

  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const rating = hover ?? f.minLb ?? 0
  return (
    <div ref={ref} className="tl-filters" role="dialog" aria-label="Filters" tabIndex={-1}>
      <div className="tl-filters__top">
        <h2>Filters</h2>
        <button type="button" onClick={onClose}>Close <Cross size={12} /></button>
      </div>
      <div className="tl-filters__body">
        <Section title="Cinema" className="tl-filter--cinema" onClear={f.cinemas.length ? () => set({ cinemas: [] }) : undefined}>
          <div className="tl-tiles">
            {LETTERS.map(l => (
              <button key={l.cinema} type="button" aria-pressed={f.cinemas.includes(l.cinema)} aria-label={`${l.name}, ${plural(cinemaCounts[l.cinema] || 0, 'screening')}`}
                className={cx('tl-tile', f.cinemas.length > 0 && !f.cinemas.includes(l.cinema) && 'is-pale')}
                onClick={() => set({ cinemas: toggle<CinemaKey>(f.cinemas, l.cinema) })}>
                <Letter letter={l} className="tl-letter" /><span>{l.name}</span>
              </button>
            ))}
          </div>
        </Section>
        <Section title="Genre" onClear={f.genre ? () => set({ genre: '' }) : undefined}>
          <div className="tl-options">
            {genres.map(g => <button key={g} type="button" className="tl-option" aria-pressed={f.genre === g} onClick={() => set({ genre: f.genre === g ? '' : g })}>{g}</button>)}
          </div>
        </Section>
        <Section title="Decade" onClear={f.decades.length ? () => set({ decades: [] }) : undefined}>
          <div className="tl-options">
            {DECADES.map(d => <button key={d} type="button" className="tl-option" aria-pressed={f.decades.includes(d)} onClick={() => set({ decades: toggle(f.decades, d) })}>{d}</button>)}
          </div>
        </Section>
        <Section title="Rating" onClear={f.minLb != null ? () => set({ minLb: null }) : undefined}>
          <div className="tl-ratingpick" onMouseLeave={() => setHover(null)}>
            {[1, 2, 3, 4, 5].map(n => (
              <span key={n}>
                <Star size={30} fill={Math.max(0, Math.min(1, rating - n + 1))} />
                {[n - 0.5, n].map(v => (
                  <button key={v} type="button" aria-label={`${v} stars or more`} aria-pressed={f.minLb === v} onMouseEnter={() => setHover(v)} onClick={() => { setHover(null); set({ minLb: v }) }} />
                ))}
              </span>
            ))}
            <b>{rating ? `${rating.toFixed(1)}+` : 'Any'}</b>
          </div>
          <p className="tl-filter__note">Letterboxd stars or more. Films with no rating are hidden.</p>
        </Section>
        <Section title="Watchlist" onClear={f.watchlist ? () => setWatchlist('') : undefined}>
          <p className="tl-filter__note tl-filter__note--before">Only films on a Letterboxd watchlist</p>
          <form className="tl-watchlist" onSubmit={e => { e.preventDefault(); setWatchlist(name.trim().toLowerCase()) }}>
            <input type="text" value={name} placeholder="Username" aria-label="Letterboxd username" onChange={e => setName(e.target.value)}
              spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" disabled={loading} />
            <button type="submit" disabled={loading}>{loading ? 'Loading' : 'Apply'}</button>
          </form>
          {error && f.watchlist && <p role="alert" className="tl-filter__error" ref={e => e?.scrollIntoView({ block: 'nearest' })}>{error}</p>}
        </Section>
        <a className="tl-link tl-filters__email" href={`mailto:${email}`}>{email}</a>
      </div>
      <div className="tl-filters__foot">
        <button type="button" className="tl-button tl-button--full" onClick={onClose}>{loading ? 'Loading watchlist' : count ? `Show ${plural(count, 'screening')}` : 'No screenings match'}</button>
        <button type="button" className="tl-button" onClick={onClear}>Clear all</button>
        <p>To filter by cinema, click its letter</p>
      </div>
    </div>
  )
}
