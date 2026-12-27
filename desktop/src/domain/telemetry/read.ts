import { type RawPoint, toWorkout, type Workout } from './workout'

export const MOST_BYTES = 50 * 1024 * 1024
export const ACCEPT = '.fit,.gpx,.tcx'

/** Every recording in a watch file. Throws with words for the person who chose it. */
export async function readWorkouts(name: string, data: Uint8Array<ArrayBuffer>): Promise<Workout[]> {
  const kind = /\.(\w+)$/.exec(name)?.[1].toLowerCase()
  if (kind === 'zip' || kind === 'gz') throw new Error('Open the ZIP first, then choose the file inside it.')
  if (kind !== 'fit' && kind !== 'gpx' && kind !== 'tcx') throw new Error('Choose a FIT, GPX or TCX file.')
  if (data.byteLength > MOST_BYTES) throw new Error('This file is larger than 50 MB.')
  if (kind === 'fit') return readFit(data)
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(data), 'application/xml')
  if (xml.getElementsByTagName('parsererror').length) throw new Error('This file could not be read. It may be damaged.')
  const found = kind === 'gpx' ? readGpx(xml) : readTcx(xml)
  if (!found.length) throw new Error('There is no recording in this file.')
  return found
}

const number = (text: string | null | undefined) => (text ? Number(text) : null)
const all = (parent: Document | Element, tag: string) => [...parent.getElementsByTagNameNS('*', tag)]
const inside = (parent: Element, tag: string) => [...parent.children].find((c) => c.localName === tag)
const textOf = (parent: Element, tag: string) => inside(parent, tag)?.textContent?.trim()

/** The values in a point, whatever the extensions around them are called. */
function leaves(element: Element, into: Record<string, string> = {}): Record<string, string> {
  for (const child of element.children) {
    if (child.children.length) leaves(child, into)
    else into[child.localName] ??= child.textContent ?? ''
  }
  return into
}

function readGpx(xml: Document): Workout[] {
  const device = xml.documentElement.getAttribute('creator')
  return all(xml, 'trk').map((track) => {
    const points = all(track, 'trkpt').map((p): RawPoint => {
      const v = leaves(p)
      return {
        at: Date.parse(v.time ?? ''),
        lat: number(p.getAttribute('lat')),
        lng: number(p.getAttribute('lon')),
        altitude: number(v.ele),
        speed: number(v.speed),
        hr: number(v.hr ?? v.heartrate),
        cadence: number(v.cad ?? v.cadence),
      }
    })
    return toWorkout('gpx', points, { name: textOf(track, 'name'), device })
  })
}

function readTcx(xml: Document): Workout[] {
  return all(xml, 'Activity').map((activity) => {
    const laps = [...activity.children].filter((c) => c.localName === 'Lap')
    const sum = (tag: string) => laps.reduce((total, lap) => total + (number(textOf(lap, tag)) ?? 0), 0)
    const points = all(activity, 'Trackpoint').map((p): RawPoint => {
      const v = leaves(p)
      return {
        at: Date.parse(v.Time ?? ''),
        lat: number(v.LatitudeDegrees),
        lng: number(v.LongitudeDegrees),
        altitude: number(v.AltitudeMeters),
        speed: number(v.Speed),
        distance: number(v.DistanceMeters),
        hr: number(v.Value), // the only Value in a point is its heart rate
        cadence: number(v.Cadence ?? v.RunCadence),
      }
    })
    const creator = inside(activity, 'Creator')
    return toWorkout('tcx', points, {
      name: activity.getAttribute('Sport'),
      device: creator && textOf(creator, 'Name'),
      distanceM: sum('DistanceMeters'),
      calories: sum('Calories'),
      maxHr: Math.max(...laps.map((lap) => number(textOf(lap, 'MaximumHeartRateBpm')) ?? 0)),
    })
  })
}

async function readFit(data: Uint8Array<ArrayBuffer>): Promise<Workout[]> {
  // Loaded when first needed: it is as large as the rest of the page.
  const { default: FitParser, getFitGarminProductDisplayName } = await import('fit-file-parser')
  const files = await new FitParser().parseFilesAsync(data.buffer).catch(() => {
    throw new Error('This file could not be read. It may be damaged.')
  })
  const at = (time: unknown) => (time ? new Date(time as string).getTime() : Number.NaN)
  return files.map((file) => {
    const sessions = file.sessions ?? []
    const total = (key: 'total_distance' | 'total_calories') => sessions.reduce((sum, s) => sum + (s[key] ?? 0), 0)
    const id = file.file_ids?.[0]
    const maker = id?.manufacturer === undefined ? null : String(id.manufacturer).replaceAll('_', ' ')
    const product = maker === 'garmin' ? getFitGarminProductDisplayName(Number(id?.product)) : null
    const points = (file.records ?? []).map((r): RawPoint => ({
      at: at(r.timestamp),
      lat: r.position_lat,
      lng: r.position_long,
      altitude: r.enhanced_altitude ?? r.altitude,
      speed: r.enhanced_speed ?? r.speed,
      distance: r.distance,
      hr: r.heart_rate,
      cadence: r.cadence,
    }))
    return toWorkout('fit', points, {
      name: sessions[0]?.sport === undefined ? null : String(sessions[0].sport).replaceAll('_', ' '),
      device: product ?? id?.product_name ?? maker,
      startedAt: at(sessions[0]?.start_time),
      distanceM: total('total_distance'),
      calories: total('total_calories'),
      avgHr: sessions.length === 1 ? sessions[0].avg_heart_rate : null,
      maxHr: Math.max(0, ...sessions.map((s) => s.max_heart_rate ?? 0)),
    })
  })
}
