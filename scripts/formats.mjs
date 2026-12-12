// Screening formats/extras ("35mm", "Q&A", ...) shown as badges in the UI.
// They are read from the cinema's own listing, because TMDb matching replaces
// `filmTitle` with the canonical title and any "(35mm)" in it is lost.

const TITLE_PATTERNS = [
  ['70mm', /\b70\s*mm\b/i],
  ['35mm', /\b35\s*mm\b/i],
  ['16mm', /\b16\s*mm\b/i],
  ['4K', /\b4\s*k\b/i],
  // "ScreenTalk" is the Barbican's name for a post-film Q&A
  ['Q&A', /\bq\s*(?:&|and)\s*a\b|\bscreentalk\b/i],
  ['Intro', /(?:\+|\bwith\b|\blive\b).*\bintro(?:duction)?\b|\bintroduced\s+by\b/i],
  ["Director's cut", /\bdirector['’]?s\s+cut\b/i],
  ['Theatrical version', /\btheatrical\s+(?:version|cut|editions?)\b/i],
  ['TV version', /\btv\s+version\b/i],
  ['Live score', /\blive\s+score\b/i],
  ['Sing-along', /\bsing[-\s]?a[-\s]?long\b/i],
]

export function detectFormats(title) {
  const t = String(title || '')
  return TITLE_PATTERNS.filter(([, re]) => re.test(t)).map(([label]) => label)
}

// Merge formats found in the title into any the scraper already set.
// Call before TMDb overwrites `filmTitle`. Safe to call more than once.
export function captureFormats(item) {
  const all = new Set([...(Array.isArray(item.formats) ? item.formats : []), ...detectFormats(item.filmTitle)])
  if (all.size) item.formats = Array.from(all)
}
