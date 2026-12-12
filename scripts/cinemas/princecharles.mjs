// scripts/cinemas/princecharles.mjs
import { chromium as pwChromium } from 'playwright'
import fs from 'node:fs/promises'

export async function fetchPrinceCharles() {
  const browser = await pwChromium.launch({ headless: true })
  const ctx = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    locale: 'en-GB',
    timezoneId: 'Europe/London'
  })
  const page = await ctx.newPage()

  const CANDIDATE_URLS = [
    'https://princecharlescinema.com/whats-on/',
    'https://www.princecharlescinema.com/whats-on/',
    'https://princecharlescinema.com/films/',
    'https://princecharlescinema.com/',
  ]

  let activeUrl = ''
  let screenings = []

  for (const [idx, url] of CANDIDATE_URLS.entries()) {
    try {
      activeUrl = url
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
      // Wait for dynamic listings to render (jacro plugin)
      try {
        await page.waitForSelector(
          '.film-title, .film_single, .poster_name, .film_showtime, .btn.date_time_btn',
          { timeout: 20000 }
        )
      } catch {}

      // Dismiss common cookie banners if present
      try {
        const cookieBtn = await page.$(
          '#onetrust-accept-btn-handler, button:has-text("Accept"), button:has-text("I Agree"), .ot-sdk-button, .fc-cta-consent'
        )
        if (cookieBtn) await cookieBtn.click({ delay: 50 })
      } catch {}

      // Small scroll to trigger lazy content
      await page.evaluate(async () => {
        await new Promise((resolve) => {
          let total = 0
          const step = 400
          const timer = setInterval(() => {
            window.scrollBy(0, step)
            total += step
            if (total >= document.body.scrollHeight) {
              clearInterval(timer)
              resolve()
            }
          }, 120)
        })
      })
      await page.waitForTimeout(600)

      // First pass: tailored extraction for PCC (jacro plugin)
      screenings = await page.$$eval('.jacro-event.movie-tabs', (blocks) => {
        const base = location.origin
        const items = []

        const monthMap = {
          jan: 0, january: 0,
          feb: 1, february: 1,
          mar: 2, march: 2,
          apr: 3, april: 3,
          may: 4,
          jun: 5, june: 5,
          jul: 6, july: 6,
          aug: 7, august: 7,
          sep: 8, sept: 8, september: 8,
          oct: 9, october: 9,
          nov: 10, november: 10,
          dec: 11, december: 11,
        }

        function parseDate(dateStr, timeStr) {
          if (!dateStr || !timeStr) return null
          const ds = dateStr.toLowerCase().replace(/\b(mon|tue|wed|thu|fri|sat|sun)\.?\b/gi, '').trim()
          const dm = ds.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)/i)
          const tm = timeStr.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i)
          if (!dm || !tm) return null
          const day = parseInt(dm[1], 10)
          const monName = dm[2].toLowerCase()
          const mon = monthMap[monName] ?? monthMap[monName.slice(0, 3)]
          if (mon == null) return null
          const now = new Date()
          let year = now.getFullYear()
          // If month already passed significantly, allow year roll-over heuristic
          if (mon < now.getMonth() - 6) year += 1
          let hour = parseInt(tm[1], 10)
          const minute = parseInt(tm[2], 10)
          const ap = tm[3]?.toLowerCase()
          if (ap === 'pm' && hour < 12) hour += 12
          if (ap === 'am' && hour === 12) hour = 0
          // Interpret parsed time in Europe/London (Playwright context TZ)
          // so DST is handled correctly; toISOString will convert to UTC.
          const d = new Date(year, mon, day, hour, minute)
          return isNaN(d) ? null : d
        }

        function cleanUrl(href) {
          try {
            const u = new URL(href, base)
            u.hash = ''
            return u.toString()
          } catch { return href }
        }

        function extractFilmUrl(block) {
          const a = block.querySelector('a[href*="/film/"], a[href*="/films/"]')
          if (a) return cleanUrl(a.getAttribute('href') || '')
          // Fallback: sometimes title is a link inside .poster_name or similar
          const b = block.querySelector('.poster_name a[href]')
          if (b) return cleanUrl(b.getAttribute('href') || '')
          return ''
        }

        function extractYearFromTitle(title) {
          const s = String(title || '')
          // Prefer explicit annotations like "(1979)" or "- 1979" at the end
          let m = s.match(/[\[(]\s*((?:19|20)\d{2})\s*[\])]\s*$/)
          if (m) return Number(m[1])
          m = s.match(/[-–—]\s*((?:19|20)\d{2})\s*$/)
          if (m) return Number(m[1])
          // Also accept bracketed year anywhere in title as annotation
          m = s.match(/[\[(]\s*((?:19|20)\d{2})\s*[\])]/)
          if (m) return Number(m[1])
          return undefined
        }

        // Year and director sit in the listing block itself, e.g.
        // .running-time "2003 | 97mins | USA" and .film-info "Directed by X".
        function extractYearFromBlock(block) {
          for (const el of block.querySelectorAll('.running-time span')) {
            const m = (el.textContent || '').trim().match(/^(?:19|20)\d{2}$/)
            if (m) return Number(m[0])
          }
          return undefined
        }

        function extractDirector(block) {
          for (const el of block.querySelectorAll('.film-info span')) {
            const m = (el.textContent || '').replace(/\s+/g, ' ').trim().match(/^Directed by\s+(.+)$/i)
            if (m) return m[1].trim()
          }
          return undefined
        }

        // Per-showtime tags worth a badge; others (SUB, £1 MEM, ...) are ignored
        const FORMAT_TAGS = {
          '35mm': '35mm',
          '70mm': '70mm',
          '35mm-dcp': '35mm / DCP',
          '4k': '4K',
          'q-a': 'Q&A',
          'intro': 'Intro',
          'preview': 'Preview',
          'live-score': 'Live score',
          'sing-along': 'Sing-along',
          'hoh': 'HOH',
        }
        function extractFormats(li) {
          const out = []
          for (const el of li.querySelectorAll('.movietag .tag')) {
            for (const c of el.classList) {
              const label = FORMAT_TAGS[c.toLowerCase()]
              if (label && !out.includes(label)) out.push(label)
            }
          }
          return out
        }

        for (const b of blocks) {
          const title = (b.querySelector('.liveeventtitle')?.textContent || '').trim()
          if (!title) continue
          const filmUrl = extractFilmUrl(b)
          const listedYear = extractYearFromBlock(b) ?? extractYearFromTitle(title)
          const director = extractDirector(b)

          const lists = b.querySelectorAll('ul.performance-list-items')
          for (const ul of lists) {
            let currentDate = ''
            for (const el of Array.from(ul.children)) {
              if (el.matches('.heading')) {
                currentDate = (el.textContent || '').replace(/\s+/g, ' ').trim()
                continue
              }
              if (!el.matches('li')) continue
              const timeText = (el.querySelector('.time')?.textContent || '').trim()
              const a = el.querySelector('a[href]')
              const href = a?.getAttribute('href') || ''
              // Sold-out shows have no booking link, only a "Sold Out" label
              const soldOut = !!el.querySelector('.soldfilm_book_button') || /\bsold\s*out\b/i.test(el.textContent || '')
              if (!currentDate || !timeText) continue
              const when = parseDate(currentDate, timeText)
              if (!when) continue
              const bookingUrl = href ? (href.startsWith('http') ? href : new URL(href, base).toString()) : (filmUrl || base)
              // Use a stable, collision-free id. The prior 28-char slice caused
              // many duplicate keys in the UI (React) and rows disappeared.
              items.push({
                id: `pcc-${title}-${when.toISOString()}`.replace(/\W+/g, ''),
                filmTitle: title,
                cinema: 'princecharles',
                screeningStart: when.toISOString(),
                bookingUrl,
                filmUrl,
                websiteYear: (listedYear && listedYear >= 1895 && listedYear <= when.getFullYear()) ? listedYear : undefined,
                director,
                formats: extractFormats(el),
                soldOut,
              })
            }
          }
        }

        // de-dup
        const seen = new Set()
        return items.filter((i) => {
          const k = i.filmTitle + '|' + i.screeningStart
          if (seen.has(k)) return false
          seen.add(k)
          return true
        })
      })

      if (screenings.length > 0) break

      // Save HTML for this attempt to aid debugging
      try {
        const html = await page.content()
        await fs.writeFile(`./tmp-pcc-attempt-${idx}.html`, html, 'utf8')
        console.log('[PCC] Saved attempt', idx, 'HTML for', url)
      } catch {}
    } catch (e) {
      // try next candidate url
      continue
    }
  }

  // Debug save if nothing found
  if (screenings.length === 0) {
    try {
      const html = await page.content()
      await fs.writeFile('./tmp-pcc.html', html, 'utf8')
      console.log('[PCC] Saved raw HTML to ./tmp-pcc.html from', activeUrl)
    } catch {}
  }

  // Limit future horizon (default 60 days)
  try {
    const now = Date.now()
    const horizonDays = Number(process.env.PCC_HORIZON_DAYS || process.env.DEFAULT_HORIZON_DAYS || 30)
    const maxTs = now + horizonDays * 24 * 60 * 60 * 1000
    screenings = screenings.filter(s => {
      const t = new Date(s.screeningStart).getTime()
      return t >= now && t <= maxTs
    })
  } catch {}

  await browser.close()
  console.log('[PCC] screenings collected:', screenings.length)
  return screenings
}

// Backward-compat exported alias in case other files used the old name
export const fetchPrincecharles = fetchPrinceCharles
