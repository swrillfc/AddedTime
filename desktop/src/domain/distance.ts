import { type Checked, checked } from './checked'
import { parseLocation, type Place } from './weather'

export type Home = { address: string; place: Place }
export type HomeDraft = { address: string; location: string }

/** Both empty means there is no home to start from. */
export function validateHome({ address, location }: HomeDraft): Checked<Home | null> {
  const parsed = parseLocation(location)
  const errors: Record<string, string> = {}
  if (!parsed.ok) errors.location = 'Paste a place link from Maps, or coordinates such as 35.4737, -81.2546'
  else if (!parsed.value && address.trim()) errors.location = 'Find the address, or paste its location'
  const place = parsed.ok ? parsed.value : null
  return checked(place && { address: address.trim(), place }, errors)
}

/** As typed in a venue's round trip. */
export const milesOf = (metres: number) => String(Number((metres / 1609.344).toFixed(1)))
