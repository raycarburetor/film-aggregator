import type { CinemaKey } from '@/types'

// The wordmark is the twelve cinemas: each has one letter of INDIE CINEMAS, in
// its own typeface. `size`, `x`, `y` and `width` are measured from the font and
// give a letter exactly 100 units tall starting at its own left edge. Letters
// are then drawn WIDTH wide, so that twelve equal columns set them tight. The
// typefaces were chosen to be near that already, as stretching shows.
const WIDTH = 86

type Letter = { cinema: CinemaKey; name: string; lines: string[]; char: string; font: string; weight?: number; size: number; x: number; y: number; width: number; drawn?: number; from?: number }

// `drawn` and `from` make the space between INDIE and CINEMAS, taken out of the
// letters on either side so their columns stay equal
export const LETTERS: Letter[] = [
  { cinema: 'ica', name: 'ICA', lines: ['ICA'], char: 'I', font: 'Gravitas One', size: 144.53, x: -6.99, y: 100, width: 73.32 },
  { cinema: 'nickel', name: 'The Nickel', lines: ['The', 'Nickel'], char: 'N', font: 'Rye', size: 128.4, x: -4.08, y: 97.18, width: 95.8 },
  { cinema: 'garden', name: 'Garden', lines: ['Garden'], char: 'D', font: 'Limelight', size: 144.73, x: -12.51, y: 100, width: 92.79 },
  { cinema: 'rio', name: 'Rio', lines: ['Rio'], char: 'I', font: 'Geostar Fill', size: 143.88, x: -2.73, y: 100, width: 75.83 },
  { cinema: 'genesis', name: 'Genesis', lines: ['Genesis'], char: 'E', font: 'Ultra', size: 139.04, x: -2.78, y: 100, width: 96.74, drawn: 79 },
  { cinema: 'closeup', name: 'Close-Up', lines: ['Close-Up'], char: 'C', font: 'Silkscreen', size: 160, x: -20, y: 100, width: 80, drawn: 80, from: 6 },
  { cinema: 'bfi', name: 'BFI Southbank', lines: ['BFI', 'Southbank'], char: 'I', font: 'Dela Gothic One', size: 137.74, x: -5.51, y: 100, width: 80.03 },
  { cinema: 'regentstreet', name: 'Regent Street', lines: ['Regent', 'Street'], char: 'N', font: 'Abril Fatface', size: 142.86, x: -3.57, y: 100, width: 88.57 },
  { cinema: 'princecharles', name: 'Prince Charles', lines: ['Prince', 'Charles'], char: 'E', font: 'Monoton', size: 123.67, x: -5.62, y: 100, width: 76.69 },
  { cinema: 'cinelumiere', name: 'Ciné Lumière', lines: ['Ciné', 'Lumière'], char: 'M', font: 'Poiret One', size: 130.89, x: -9.82, y: 98.17, width: 100.65 },
  { cinema: 'barbican', name: 'Barbican', lines: ['Barbican'], char: 'A', font: 'Righteous', size: 142.82, x: -8.16, y: 100, width: 79.99 },
  { cinema: 'castle', name: 'Castle', lines: ['Castle'], char: 'S', font: 'UnifrakturCook', weight: 700, size: 133.42, x: -2.67, y: 101.95, width: 92.12 },
]

// Only the letters used, so all twelve typefaces together are a few kilobytes
export const LETTER_FONTS_URL = `https://fonts.googleapis.com/css2?${
  LETTERS.map(l => `family=${l.font.replace(/ /g, '+')}${l.weight ? `:wght@${l.weight}` : ''}`).join('&')
}&text=${Array.from(new Set(LETTERS.map(l => l.char))).join('')}&display=block`

// Height comes from CSS
export function Letter({ letter: l, className }: { letter: Letter; className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${WIDTH} 100`} style={{ aspectRatio: WIDTH / 100 }} aria-hidden="true">
      <text x={l.x} y={l.y} transform={`translate(${l.from ?? 0}) scale(${((l.drawn ?? WIDTH) / l.width).toFixed(4)} 1)`}
        fontFamily={`'${l.font}'`} fontWeight={l.weight ?? 400} fontSize={l.size} fill="currentColor">{l.char}</text>
    </svg>
  )
}
