import { NextRequest, NextResponse } from 'next/server'
import { screeningToICS } from '@/lib/ics'
import { applyFilters, loadAllListingsCached } from '@/lib/listings'
import { displayTitle } from '@/lib/title'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// GET /api/calendar?id=<screening id> → .ics file. Served rather than built in
// the page because iOS only offers "Add to Calendar" for a real text/calendar URL.
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id')
  let item
  try {
    item = applyFilters(await loadAllListingsCached(), { window: 'all' }).find(i => i.id === id)
  } catch {
    return new NextResponse('Listings are unavailable right now.', { status: 503 })
  }
  if (!item) return new NextResponse('This screening is no longer listed.', { status: 404 })
  const name = displayTitle(item.filmTitle).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'screening'
  return new NextResponse(screeningToICS(item), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${name}.ics"`,
    },
  })
}
