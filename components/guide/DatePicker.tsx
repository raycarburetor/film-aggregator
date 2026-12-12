'use client'
import { useEffect, useRef, useState } from 'react'
import { addDays, dayNumber, monthName, plural, shortDay, weekday } from '@/lib/guide'
import { Cross } from './bits'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Each day with how many screenings match
export default function DatePicker({ day, today, lastDay, counts, onPick, onClose }: {
  day: string | null
  today: string
  lastDay: string
  counts: Record<string, number>
  onPick: (day: string) => void
  onClose: () => void
}) {
  const [month, setMonth] = useState((day ?? today).slice(0, 7))
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const onDown = (e: MouseEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [onClose])

  const first = `${month}-01`
  const lead = WEEKDAYS.indexOf(weekday(first))
  const days: string[] = []
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d)
  return (
    <div ref={ref} className="tl-cal" role="dialog" aria-label="Pick a date" tabIndex={-1}>
      <div className="tl-cal__top"><h2>Pick a date</h2><button type="button" onClick={onClose}>Close <Cross size={12} /></button></div>
      <div className="tl-cal__month">
        <button type="button" aria-label="Previous month" disabled={month <= today.slice(0, 7)} onClick={() => setMonth(addDays(first, -1).slice(0, 7))}>
          <svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M8.5 1.5L2 8l6.5 6.5" /></svg>
        </button>
        <h3 aria-live="polite">{monthName(first, 'long')} {month.slice(0, 4)}</h3>
        <button type="button" aria-label="Next month" disabled={month >= lastDay.slice(0, 7)} onClick={() => setMonth(addDays(days[days.length - 1], 1).slice(0, 7))}>
          <svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M1.5 1.5L8 8l-6.5 6.5" /></svg>
        </button>
      </div>
      <div className="tl-cal__days">
        {WEEKDAYS.map(d => <span key={d} className="tl-cal__weekday" aria-hidden="true">{d}</span>)}
        {days.map((d, i) => {
          const n = d < today ? 0 : counts[d] || 0
          return (
            <button key={d} type="button" disabled={!n} aria-pressed={d === day} aria-label={`${shortDay(d)}, ${plural(n, 'screening')}`}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined} onClick={() => onPick(d)}>
              <b>{dayNumber(d)}</b><span>{n || ''}</span>
            </button>
          )
        })}
      </div>
      <p className="tl-cal__note">The small number is how many screenings there are.</p>
    </div>
  )
}
