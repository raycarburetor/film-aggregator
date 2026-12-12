import { useEffect, useRef } from 'react'
import type { Film } from '@/lib/guide'

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

// Matches the breakpoint in guide.css
export const isPhoneLayout = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1279px)').matches

export const filmFacts = (film: Film) => [film.director, film.year, film.runtime && `${film.runtime} min`].filter(Boolean).join(', ')

const STAR = 'M12 2 L14.9 8.63 L22 9.24 L16.54 13.97 L18.18 21 L12 17.27 L5.82 21 L7.46 13.97 L2 9.24 L9.1 8.63 Z'

export function Star({ fill = 1, size }: { fill?: number; size: number }) {
  return (
    <span className="tl-star" style={{ width: size, height: size }}>
      {fill < 1 && <svg viewBox="0 0 24 24" aria-hidden="true"><path d={STAR} fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>}
      {fill > 0 && <span style={{ width: `${fill * 100}%` }}><svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: size }}><path d={STAR} fill="currentColor" /></svg></span>}
    </span>
  )
}

export function Stars({ value, size }: { value: number; size: number }) {
  return <span className="tl-stars">{[1, 2, 3, 4, 5].map(n => <Star key={n} size={size} fill={Math.max(0, Math.min(1, value - n + 1))} />)}</span>
}

export function Rating({ value }: { value: number }) {
  return <span className="tl-rating"><Star size={12} /><span className="tl-sr">Letterboxd rating </span>{value.toFixed(1)}</span>
}

export function Cross({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" strokeWidth="1.8" /></svg>
}

// Lets the phone's back button close what is open instead of leaving the site,
// by giving it a history entry of its own. The entry keeps Next's state, which
// reloads the page on entries it doesn't recognise.
export function useBackButton(open: boolean, close: () => void) {
  const pushed = useRef(false)
  const removal = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => {
    if (!open) return
    clearTimeout(removal.current)
    if (!pushed.current) {
      // From the prototype so Google Analytics doesn't count a page view
      History.prototype.pushState.call(window.history, { ...window.history.state, tlOpen: true }, '', window.location.href)
      pushed.current = true
    }
    const onPop = () => { pushed.current = false; close() }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      // Closed some other way, so drop the entry. Deferred because React runs
      // this effect twice in development.
      removal.current = setTimeout(() => {
        if (pushed.current) { pushed.current = false; window.history.back() }
      }, 0)
    }
  }, [open, close])
}
