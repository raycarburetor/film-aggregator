import { LETTERS, Letter } from '@/components/guide/letters'

export const metadata = { title: 'Page not found, Indie Cinemas London' }

export default function NotFound() {
  return (
    <div className="tl tl--plain">
      <a href="/" className="tl-wordmark" aria-label="Indie Cinemas London">
        {LETTERS.map(l => <Letter key={l.cinema} letter={l} className="tl-letter" />)}
      </a>
      <main className="tl-none">
        <h1>Page not found</h1>
        <a className="tl-none__way" href="/"><span>See what’s on today</span></a>
      </main>
    </div>
  )
}
