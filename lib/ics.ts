import type { Screening } from '@/types'
import { CINEMAS } from './cinemas'
import { displayTitle } from './title'

const escapeText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

const toUtcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

// RFC 5545: lines are at most 75 bytes; continuations start with a space
function fold(line: string): string {
  const out: string[] = []
  let cur = ''
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 74) { out.push(cur); cur = '' }
    cur += ch
  }
  out.push(cur)
  return out.join('\r\n ')
}

export function screeningToICS(s: Screening): string {
  const start = new Date(s.screeningStart)
  // `screeningEnd` is start + running time, without trailers. Two hours when unknown.
  const end = s.screeningEnd ? new Date(s.screeningEnd) : new Date(start.getTime() + 2 * 60 * 60 * 1000)
  const cinema = CINEMAS.find(c => c.key === s.cinema)
  const notes = [
    s.formats?.length ? s.formats.join(', ') : '',
    s.bookingUrl ? `Tickets: ${s.bookingUrl}` : '',
    'End time is an estimate.',
  ].filter(Boolean)
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Indie Cinemas London//EN',
    'BEGIN:VEVENT',
    `UID:${escapeText(s.id)}@indiecinemas.london`,
    `DTSTAMP:${toUtcStamp(new Date())}`,
    `DTSTART:${toUtcStamp(start)}`,
    `DTEND:${toUtcStamp(end)}`,
    `SUMMARY:${escapeText(displayTitle(s.filmTitle))}`,
    `LOCATION:${escapeText(cinema ? `${cinema.label}, ${cinema.address}` : s.cinema)}`,
    `DESCRIPTION:${escapeText(notes.join('\n'))}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n'
}
