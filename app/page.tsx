import RedesignApp from '@/components/redesign/RedesignApp'
import { applyFilters, loadAllListings, loadAllListingsCached } from '@/lib/listings'
import type { Screening } from '@/types'

export const dynamic = 'force-dynamic'

type SearchParams = Record<string, string | string[] | undefined>

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  let all: Screening[]
  try {
    all = await loadAllListingsCached()
  } catch {
    all = await loadAllListings()
  }
  // Pass all upcoming screenings to the client; client does window + filter logic.
  const upcoming = applyFilters(all, { window: 'all' })
  const query = new URLSearchParams(
    Object.entries(searchParams).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : []))
  ).toString()
  return <RedesignApp items={upcoming} query={query} />
}
