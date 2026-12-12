'use client'
import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { CINEMAS } from '@/lib/cinemas'
import type { Film } from '@/lib/guide'
import { LETTERS } from './letters'
import FilmDates from './FilmDates'
import { Cross, Stars, filmFacts } from './bits'

const mapUrl = (c: (typeof CINEMAS)[number]) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${c.label}, ${c.address}`)}`
const directorUrl = (name: string) => `https://letterboxd.com/director/${name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')}/`

export default function FilmSheet({ film, onClose }: { film: Film; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) {
      dialog.showModal()
      // Not its first button: Safari outlines that as if it had been tabbed to
      dialog.focus()
    }
    return () => dialog?.close()
  }, [])
  const letters = LETTERS.filter(l => film.screenings.some(s => s.cinema === l.cinema))
  const letterboxdUrl = film.tmdbId ? `https://letterboxd.com/tmdb/${film.tmdbId}/` : null
  const rest = filmFacts({ ...film, director: undefined })
  return (
    <dialog ref={ref} className="tl-sheet" tabIndex={-1} aria-labelledby="tl-sheet-title" onCancel={e => { e.preventDefault(); onClose() }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="tl-sheet__page">
        <button type="button" className="tl-sheet__close" onClick={onClose}>Close <Cross size={12} /></button>
        <div className="tl-sheet__about">
          {film.posterPath && <img src={`https://image.tmdb.org/t/p/w500${film.posterPath}`} alt="" width={500} height={750} />}
          <div className="tl-sheet__text">
            <h2 id="tl-sheet-title">{film.title}</h2>
            <p className="tl-sheet__facts">
              {film.director && <><a href={directorUrl(film.director)} target="_blank" rel="noopener noreferrer">{film.director}</a>{rest && ', '}</>}{rest}
              {film.genres.length > 0 && <><br />{film.genres.join(', ')}</>}
            </p>
            {film.synopsis && <p className="tl-sheet__synopsis">{film.synopsis}</p>}
            {(film.letterboxd != null || letterboxdUrl) && (
              <p className="tl-sheet__rating">
                {film.letterboxd != null && <span aria-label={`Rated ${film.letterboxd.toFixed(1)} out of 5 on Letterboxd`} role="img"><Stars value={film.letterboxd} size={22} />{film.letterboxd.toFixed(1)}</span>}
                {letterboxdUrl && <a className="tl-link" href={letterboxdUrl} target="_blank" rel="noopener noreferrer">View on Letterboxd</a>}
              </p>
            )}
          </div>
        </div>
        <div className="tl-sheet__head" style={{ '--n': letters.length } as CSSProperties}>
          <h3>Pick a time to book</h3>
          <div className="tl-cells" aria-hidden="true">
            {letters.map(l => (
              <div key={l.cinema} className="tl-cell">{l.name}</div>
            ))}
          </div>
        </div>
        <FilmDates screenings={film.screenings} letters={letters} />
        <h3 className="tl-sheet__where">Getting there</h3>
        <ul className="tl-places">
          {letters.map(l => {
            const c = CINEMAS.find(x => x.key === l.cinema)!
            return <li key={c.key}><a href={mapUrl(c)} target="_blank" rel="noopener noreferrer"><b>{l.name}</b><span>{c.address}</span></a></li>
          })}
        </ul>
      </div>
    </dialog>
  )
}
