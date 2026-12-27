import { FitBaseType, FitEncoder } from 'fit-file-parser/encoder'

export const START = Date.UTC(2026, 8, 12, 18, 30)
type Fix = { s: number; lat: number; lng: number; hr?: number; speed?: number; distance?: number }

/** A run up and down a pitch, one point a second. */
export const run = (seconds: number, every = 1): Fix[] =>
  Array.from({ length: Math.floor(seconds / every) + 1 }, (_, i) => {
    const s = i * every
    const leg = s % 60
    return {
      s,
      lat: 35.5 + (leg < 30 ? leg : 60 - leg) * 0.00003,
      lng: -81.2,
      hr: 120 + (s % 40),
      speed: 3.3,
      distance: s * 3.3,
    }
  })

const iso = (s: number, start: number) => new Date(start + s * 1000).toISOString()

export const gpx = (points: Fix[], { start = START, name = 'Afternoon Match' } = {}) => `<?xml version="1.0"?>
<gpx version="1.1" creator="Garmin Connect" xmlns="http://www.topografix.com/GPX/1/1" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
<metadata><time>${iso(0, start)}</time></metadata><trk><name>${name}</name><trkseg>
${points.map((p) => `<trkpt lat="${p.lat}" lon="${p.lng}"><ele>250.5</ele><time>${iso(p.s, start)}</time><extensions><ns3:TrackPointExtension>${p.hr ? `<ns3:hr>${p.hr}</ns3:hr>` : ''}<ns3:cad>80</ns3:cad></ns3:TrackPointExtension></extensions></trkpt>`).join('\n')}
</trkseg></trk></gpx>`

export const tcx = (points: Fix[], start = START) => `<?xml version="1.0"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ax="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Activities><Activity Sport="Running"><Id>${iso(0, start)}</Id>
<Lap StartTime="${iso(0, start)}"><DistanceMeters>9000</DistanceMeters><Calories>400</Calories><MaximumHeartRateBpm><Value>181</Value></MaximumHeartRateBpm><Track>
${points.map((p) => `<Trackpoint><Time>${iso(p.s, start)}</Time><Position><LatitudeDegrees>${p.lat}</LatitudeDegrees><LongitudeDegrees>${p.lng}</LongitudeDegrees></Position><DistanceMeters>${p.distance}</DistanceMeters><HeartRateBpm><Value>${p.hr}</Value></HeartRateBpm><Extensions><ax:TPX><ax:Speed>${p.speed}</ax:Speed></ax:TPX></Extensions></Trackpoint>`).join('')}
</Track></Lap><Lap StartTime="${iso(60, start)}"><DistanceMeters>500</DistanceMeters><Calories>20</Calories></Lap><Creator><Name>Forerunner 265</Name></Creator></Activity></Activities></TrainingCenterDatabase>`

export function fit(points: Fix[], start = START): Uint8Array<ArrayBuffer> {
  const u8 = FitBaseType.Uint8,
    u16 = FitBaseType.Uint16,
    u32 = FitBaseType.Uint32,
    s32 = FitBaseType.Sint32
  const at = (s: number) => FitEncoder.toFitTimestamp(new Date(start + s * 1000))
  const field = (number: number, size: number, baseType: FitBaseType, value: number) => ({
    number,
    size,
    baseType,
    value,
  })
  const encoder = new FitEncoder()
  encoder.writeMessage(0, [
    field(0, 1, FitBaseType.Enum, 4),
    field(1, 2, u16, 1),
    field(2, 2, u16, 4257),
    field(4, 4, u32, at(0)),
  ])
  for (const p of points)
    encoder.writeMessage(20, [
      field(253, 4, u32, at(p.s)),
      field(0, 4, s32, Math.round((p.lat * 2 ** 31) / 180)),
      field(1, 4, s32, Math.round((p.lng * 2 ** 31) / 180)),
      field(3, 1, u8, p.hr ?? 255),
      field(5, 4, u32, Math.round((p.distance ?? 0) * 100)),
      field(73, 4, u32, Math.round((p.speed ?? 0) * 1000)),
    ])
  const end = points.at(-1)!.s
  encoder.writeMessage(18, [
    field(253, 4, u32, at(end)),
    field(2, 4, u32, at(0)),
    field(7, 4, u32, end * 1000),
    field(9, 4, u32, 950000),
    field(11, 2, u16, 640),
    field(16, 1, u8, 141),
    field(17, 1, u8, 183),
    field(5, 1, FitBaseType.Enum, 1),
  ])
  return new Uint8Array(encoder.close())
}
