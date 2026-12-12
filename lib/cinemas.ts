import type { CinemaKey } from '@/types'

export const CINEMAS: { key: CinemaKey; label: string; address: string }[] = [
  { key: 'bfi', label: 'BFI Southbank', address: 'Belvedere Road, London SE1 8XT' },
  { key: 'princecharles', label: 'Prince Charles Cinema', address: '7 Leicester Place, London WC2H 7BY' },
  { key: 'ica', label: 'ICA', address: 'The Mall, London SW1Y 5AH' },
  { key: 'castle', label: 'The Castle Cinema', address: "64-66 Brooksby's Walk, London E9 6DA" },
  { key: 'garden', label: 'The Garden Cinema', address: '39-41 Parker Street, London WC2B 5PQ' },
  { key: 'genesis', label: 'Genesis Cinema', address: '93-95 Mile End Road, London E1 4UJ' },
  { key: 'closeup', label: 'Close-Up', address: '97 Sclater Street, London E1 6HR' },
  { key: 'barbican', label: 'Barbican', address: 'Silk Street, London EC2Y 8DS' },
  { key: 'rio', label: 'Rio Cinema', address: '107 Kingsland High Street, London E8 2PB' },
  { key: 'cinelumiere', label: 'Ciné Lumière', address: '17 Queensberry Place, London SW7 2DT' },
  { key: 'nickel', label: 'The Nickel', address: '117-119 Clerkenwell Road, London EC1R 5BY' },
  { key: 'regentstreet', label: 'Regent Street Cinema', address: '307 Regent Street, London W1B 2HW' },
]
