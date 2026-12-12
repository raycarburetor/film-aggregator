import type { CSSProperties } from 'react'
import type { Screening } from '@/types'
import { dayOf, formatsOf, groupByDay, shortDay, timeOf, todayKey } from '@/lib/guide'
import { LETTERS } from './letters'
import { cx } from './bits'

function Show({ screening: s, cinema }: { screening: Screening; cinema: string }) {
  const formats = formatsOf(s)
  const what = `${timeOf(s)} at ${cinema}, ${shortDay(dayOf(s))}`
  return (
    <span className={cx('tl-show', s.soldOut && 'is-soldout')}>
      {/* Sold-out shows keep their link: cinemas often release returns */}
      {s.bookingUrl
        ? <a className="tl-show__time" href={s.bookingUrl} target="_blank" rel="noopener noreferrer" aria-label={`${s.soldOut ? 'Sold out' : 'Book'}: ${what}`}>{timeOf(s)}</a>
        : <span className="tl-show__time">{timeOf(s)}</span>}
      <a className="tl-show__cal" href={`/api/calendar?id=${encodeURIComponent(s.id)}`} title="Add to calendar" aria-label={`Add to calendar: ${what}`}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 12V5H3v16h9M3 10h18M8 2v4M16 2v4M18 15v6M15 18h6" /></svg>
      </a>
      {formats.length > 0 && <span className="tl-show__format">{formats.join(', ')}</span>}
    </span>
  )
}

// A film's screenings: a row for each date, a column for each cinema
export default function FilmDates({ screenings, letters }: { screenings: Screening[]; letters: typeof LETTERS }) {
  const all = letters.length === LETTERS.length
  return (
    <div className="tl-dates" style={all ? undefined : ({ '--n': letters.length } as CSSProperties)}>
      {groupByDay(screenings).map(([day, shows]) => (
        <div key={day} className={cx('tl-date', all ? 'tl-grid' : 'tl-date--few')}>
          <h3 className="tl-date__day">{day === todayKey() ? 'Today' : shortDay(day)}</h3>
          <div className="tl-cells">
            {letters.map(l => {
              const here = shows.filter(s => s.cinema === l.cinema)
              return (
                <div key={l.cinema} className={cx('tl-cell', !here.length && 'is-empty')}>
                  <span className="tl-cell__name">{l.name}</span>
                  <span className="tl-shows">{here.map(s => <Show key={s.id} screening={s} cinema={l.name} />)}</span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
