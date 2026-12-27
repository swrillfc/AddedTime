import { type Checked, checked } from '@/domain/checked'
import { parseLocation, type Place } from '@/domain/weather'

/** Metres on the real pitch: x along its length, y across it, from the bottom left as drawn. */
export type Spot = { x: number; y: number }
export type Corners = [Place, Place, Place, Place]
export type Calibration = {
  /** In order around the pitch, a long side first. */
  corners: Corners
  length: number
  width: number
  /** How far the corners are from a true rectangle, in metres. */
  rms: number
  toPitch: (p: Place) => Spot
}

export const YARD = 0.9144
const EARTH = 6_371_008.8
const rad = Math.PI / 180

/** Flat metres east and north of a place. Over a pitch, the curve of the earth is nothing. */
export function flat(origin: Place) {
  const east = EARTH * rad * Math.cos(origin.lat * rad)
  const north = EARTH * rad
  return {
    from: (p: Place): Spot => ({ x: (p.lng - origin.lng) * east, y: (p.lat - origin.lat) * north }),
    to: ({ x, y }: Spot): Place => ({ lat: origin.lat + y / north, lng: origin.lng + x / east }),
  }
}

/** The place this many metres east and north. */
export const near = (p: Place, east: number, north: number): Place => flat(p).to({ x: east, y: north })

export const middle = (places: Place[]): Place => ({
  lat: places.reduce((sum, p) => sum + p.lat, 0) / places.length,
  lng: places.reduce((sum, p) => sum + p.lng, 0) / places.length,
})

/** A pitch to start from. Its length points this many degrees north of east. */
export function rectangle(centre: Place, length = 105, width = 68, bearing = 0): Corners {
  const [cos, sin] = [Math.cos(bearing * rad), Math.sin(bearing * rad)]
  const at = (x: number, y: number) => near(centre, x * cos - y * sin, x * sin + y * cos)
  const [l, w] = [length / 2, width / 2]
  return [at(-l, -w), at(l, -w), at(l, w), at(-l, w)]
}

const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y)

/** Fits a rectangle to four corners, placed in any order. */
export function calibrate(places: Corners): Checked<Calibration> {
  const centre = middle(places)
  const { from } = flat(centre)
  let around = places
    .map((place) => ({ place, spot: from(place) }))
    .sort((a, b) => Math.atan2(a.spot.y, a.spot.x) - Math.atan2(b.spot.y, b.spot.x))
  const turn = (n: number) => (around = [...around.slice(n), ...around.slice(0, n)])
  const side = (i: number) => apart(around[i].spot, around[(i + 1) % 4].spot)
  if (side(0) + side(2) < side(1) + side(3)) turn(1)
  // East to the right, so the drawing looks much like the map; for a pitch running north, north.
  const [a, b] = around
  if (b.spot.x - a.spot.x + (b.spot.y - a.spot.y) * 1e-6 < 0) turn(2)

  const spots = around.map((c) => c.spot)
  const length = (side(0) + side(2)) / 2
  const width = (side(1) + side(3)) / 2
  const targets = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) => ({ x: (x * length) / 2, y: (y * width) / 2 }))
  const angle = Math.atan2(
    spots.reduce((sum, p, i) => sum + p.x * targets[i].y - p.y * targets[i].x, 0),
    spots.reduce((sum, p, i) => sum + p.x * targets[i].x + p.y * targets[i].y, 0),
  )
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const rotate = ({ x, y }: Spot): Spot => ({ x: x * cos - y * sin, y: x * sin + y * cos })
  const rms = Math.sqrt(spots.reduce((sum, p, i) => sum + apart(rotate(p), targets[i]) ** 2, 0) / 4)

  const yards = (m: number) => Math.round(m / YARD)
  const errors: Record<string, string> = {}
  if (length < 30 || length > 130 || width < 20 || width > 100)
    errors.corners = `This would be ${yards(length)} by ${yards(width)} yards, which is not the size of a pitch.`
  else if (rms > 10) errors.corners = 'These corners do not make a rectangle. One of them is in the wrong place.'
  return checked(
    {
      corners: around.map((c) => c.place) as Corners,
      length,
      width,
      rms,
      toPitch: (p: Place) => {
        const { x, y } = rotate(from(p))
        return { x: x + length / 2, y: y + width / 2 }
      },
    },
    errors,
  )
}

/** Corners typed or pasted from a map. */
export function toCorners(typed: string[]): Checked<Corners> {
  const errors: Record<string, string> = {}
  const places = typed.map((text, i) => {
    const place = parseLocation(text)
    if (!place.ok) errors[i] = 'Paste a place link from Maps, or coordinates such as 35.4737, -81.2546'
    else if (!place.value) errors[i] = 'Required'
    return place.ok ? place.value : null
  })
  return checked(places as Corners, errors)
}
