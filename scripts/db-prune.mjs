// Prune Postgres listings to match data/listings.json (by id).
// Past screenings always go; upcoming ones are guarded per cinema (see Safety 2).
// Usage: node scripts/db-prune.mjs [--dry-run] [--force]
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs/promises'
import pg from 'pg'
import './load-env.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

function sanitizeTableName(name) {
  const fallback = 'listings'
  if (!name) return fallback
  return /^[A-Za-z0-9_]+$/.test(name) ? name : fallback
}

async function main() {
  const cs = process.env.DATABASE_URL
  if (!cs) throw new Error('DATABASE_URL is not set in environment')
  const table = sanitizeTableName(process.env.LISTINGS_TABLE)

  // Match db-seed SSL behavior: enable SSL when requested/hosted and
  // relax cert verification to avoid SELF_SIGNED_CERT_IN_CHAIN locally.
  const needsSsl = /sslmode=require/i.test(cs) || /[?&]ssl=true/i.test(cs) || /(supabase|neon|vercel)/i.test(cs)
  let connectionString = cs
  try {
    const u = new URL(cs)
    if (u.searchParams.get('ssl') === 'true') {
      u.searchParams.delete('ssl')
      connectionString = u.toString()
    }
  } catch {}
  const pool = new pg.Pool({
    connectionString,
    ssl: needsSsl || process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
    max: 5,
  })

  const file = path.join(root, 'data', 'listings.json')
  const stat = await fs.stat(file)
  const txt = await fs.readFile(file, 'utf8')
  const json = JSON.parse(txt)
  if (!Array.isArray(json)) throw new Error('data/listings.json is not an array')

  // Optional scope: only prune within one cinema. Paired with CINEMA_SCOPE
  // in db-seed so a per-cinema run cannot delete rows for other cinemas.
  const scope = (process.env.CINEMA_SCOPE || '').trim().toLowerCase() || null
  const scoped = scope ? json.filter((i) => String(i?.cinema || '').toLowerCase() === scope) : json
  const ids = Array.from(new Set(scoped.map((i) => String(i.id)).filter(Boolean)))
  if (ids.length === 0) {
    console.warn(`[db-prune] No ids in data/listings.json${scope ? ` for cinema=${scope}` : ''}; refusing to prune to avoid deleting everything`)
    return
  }

  // Safety: force flag to override the guards below.
  const force = process.argv.includes('--force') || /^(1|true|yes)$/i.test(String(process.env.PRUNE_FORCE || ''))

  // Safety 1: refuse to prune with a stale listings.json. Guards against the
  // "local scraper hasn't been run in weeks" case that previously wiped prod.
  const maxAgeHours = Number(process.env.PRUNE_MAX_AGE_HOURS ?? 6)
  const ageHours = (Date.now() - stat.mtimeMs) / 3_600_000
  if (!force && Number.isFinite(maxAgeHours) && maxAgeHours > 0 && ageHours > maxAgeHours) {
    console.error(`[db-prune] Refusing to prune: data/listings.json is ${ageHours.toFixed(1)}h old (> PRUNE_MAX_AGE_HOURS=${maxAgeHours}). Re-run the scraper, or pass --force.`)
    process.exitCode = 1
    return
  }

  const client = await pool.connect()
  try {
    const { rows } = await client.query(
      `select id, cinema, coalesce(screening_start > now(), false) as upcoming from ${table}${scope ? ` where cinema = $1` : ''}`,
      scope ? [scope] : [],
    )
    const keep = new Set(ids)
    const scrapedCinemas = new Set(scoped.map((i) => String(i?.cinema || '')))
    const toDelete = []

    // Expired screenings are hidden by the app and never reappear in a scrape,
    // so deleting them is always safe. They must not count towards the guard
    // below: when they did, one gap in the cron pushed the delete share past
    // the limit, the refusal left them in place, and it could never recover.
    const byCinema = new Map()
    for (const r of rows) {
      if (!r.upcoming) {
        if (!keep.has(r.id)) toDelete.push(r.id)
        continue
      }
      const c = byCinema.get(r.cinema) || { upcoming: 0, missing: [] }
      c.upcoming++
      if (!keep.has(r.id)) c.missing.push(r.id)
      byCinema.set(r.cinema, c)
    }
    const nPast = toDelete.length

    // Safety 2: judge upcoming rows per cinema. A blocked scraper often exits 0
    // with few or no items (BFI/Close-Up behind Cloudflare), so a cinema that
    // lost too much keeps its rows; they expire by themselves. An empty scrape
    // is never trusted, even with --force.
    const maxPct = Number(process.env.PRUNE_MAX_DELETE_PCT ?? 50)
    const guardOn = !force && Number.isFinite(maxPct) && maxPct > 0
    let nCinemas = 0
    let nHeld = 0
    for (const [cinema, { upcoming, missing }] of byCinema) {
      nCinemas++
      if (!missing.length) continue
      const pct = (missing.length / upcoming) * 100
      const empty = !scrapedCinemas.has(cinema)
      if (empty || (guardOn && pct > maxPct)) {
        nHeld++
        const why = empty ? 'scrape returned nothing' : `${pct.toFixed(1)}% > PRUNE_MAX_DELETE_PCT=${maxPct}`
        console.warn(`[db-prune] Keeping ${missing.length}/${upcoming} unmatched upcoming rows for ${cinema}: ${why}`)
        continue
      }
      toDelete.push(...missing)
    }

    const label = `[db-prune]${scope ? ` cinema=${scope}:` : ''}`
    const detail = `${nPast} past, ${toDelete.length - nPast} upcoming`
    if (process.argv.includes('--dry-run')) {
      console.log(`${label} Dry run: would delete ${toDelete.length} rows (${detail}); ${rows.length} -> ${rows.length - toDelete.length}`)
    } else {
      const res = await client.query(`delete from ${table} where id = any($1)`, [toDelete])
      const nDeleted = res.rowCount || 0
      console.log(`${label} Deleted ${nDeleted} rows (${detail}); ${rows.length} -> ${rows.length - nDeleted}`)
    }

    // One blocked cinema is routine; every cinema tripping the guard is not.
    if (nCinemas > 0 && nHeld === nCinemas) {
      console.error('[db-prune] Every cinema tripped the guard; the scrape looks broken.')
      process.exitCode = 1
    }
  } finally {
    client.release()
    await pool.end().catch(() => {})
  }
}

main().catch((e) => {
  console.error('[db-prune] failed:', e)
  process.exitCode = 1
})
