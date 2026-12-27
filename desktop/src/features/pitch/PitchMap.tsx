import { useQuery } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { near } from '@/domain/telemetry/pitch'
import type { Place } from '@/domain/weather'
import { call } from '@/features/distance/RoundTrip'
import { useHasMapKey } from './MapsPage'

const WIDTH = 760
const HEIGHT = 540
type View = Place & { zoom: number }

/** Mapbox draws the world 512 pixels wide at zoom 0, and twice as wide at each step after it. */
const world = (zoom: number) => 512 * 2 ** zoom
const toPixels = (p: Place, zoom: number) => ({
  x: ((p.lng + 180) / 360) * world(zoom),
  y: ((1 - Math.asinh(Math.tan((p.lat * Math.PI) / 180)) / Math.PI) / 2) * world(zoom),
})
const toPlace = (x: number, y: number, zoom: number): Place => ({
  lng: (x / world(zoom)) * 360 - 180,
  lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / world(zoom)))) * 180) / Math.PI,
})

/** As text in the page: its security policy lets no other kind of address in. */
async function picture({ lat, lng, zoom }: View): Promise<string> {
  const args = { lat, lng, zoom, width: WIDTH, height: HEIGHT }
  const bytes = new Uint8Array(
    await invoke<ArrayBuffer>('satellite_image', args).catch((e) => {
      throw new Error(String(e))
    }),
  )
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return `data:image/${bytes[0] === 0x89 ? 'png' : 'jpeg'};base64,${btoa(text)}`
}

/** Four corners to drag, on a satellite picture when there is a token, over the track of a match there. */
export function PitchMap({
  centre,
  corners,
  track,
  onMove,
}: {
  centre: Place
  corners: (Place | null)[]
  track: Place[]
  onMove: (corner: number, to: Place) => void
}) {
  const [view, setView] = useState<View>({ ...centre, zoom: 17.25 })
  const [slide, setSlide] = useState({ x: 0, y: 0 })
  const drag = useRef<{ corner: number | null; x: number; y: number } | null>(null)
  const { data: hasKey } = useHasMapKey()
  const { data: image, error } = useQuery({
    queryKey: ['satellite', view],
    queryFn: () => picture(view),
    enabled: hasKey === true,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 60_000,
  })

  const middle = toPixels(view, view.zoom)
  const at = (p: Place) => {
    const { x, y } = toPixels(p, view.zoom)
    return { x: x - middle.x + WIDTH / 2 + slide.x, y: y - middle.y + HEIGHT / 2 + slide.y }
  }
  const pointer = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - box.left) / box.width) * WIDTH, y: ((e.clientY - box.top) / box.height) * HEIGHT }
  }
  const down = (e: PointerEvent<SVGSVGElement>) => {
    const { x, y } = pointer(e)
    const nearest = corners
      .map((c, i) => ({ i, d: c ? Math.hypot(at(c).x - x, at(c).y - y) : Number.POSITIVE_INFINITY }))
      .sort((a, b) => a.d - b.d)[0]
    drag.current = { corner: nearest.d < 18 ? nearest.i : null, x, y }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (!drag.current) return
    const { x, y } = pointer(e)
    const { corner } = drag.current
    if (corner === null) setSlide({ x: x - drag.current.x, y: y - drag.current.y })
    else onMove(corner, toPlace(middle.x + x - WIDTH / 2, middle.y + y - HEIGHT / 2, view.zoom))
  }
  const up = () => {
    if (drag.current?.corner === null && (slide.x || slide.y))
      setView((v) => ({ ...v, ...toPlace(middle.x - slide.x, middle.y - slide.y, v.zoom) }))
    drag.current = null
    setSlide({ x: 0, y: 0 })
  }
  const nudge = (corner: number, place: Place) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 5 : 0.5
    const by = { ArrowUp: [0, step], ArrowDown: [0, -step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[e.key]
    if (!by) return
    e.preventDefault()
    onMove(corner, near(place, by[0], by[1]))
  }
  const zoom = (by: number) => setView((v) => ({ ...v, zoom: Math.min(20, Math.max(14, v.zoom + by)) }))

  const placed = corners.filter((c) => c !== null)
  const centreOf = { x: 0, y: 0 }
  for (const c of placed) {
    centreOf.x += at(c).x / placed.length
    centreOf.y += at(c).y / placed.length
  }
  // Around the pitch, whatever order they were placed in.
  const outline = placed
    .map(at)
    .sort((a, b) => Math.atan2(a.y - centreOf.y, a.x - centreOf.x) - Math.atan2(b.y - centreOf.y, b.x - centreOf.x))
  const line = (points: { x: number; y: number }[]) =>
    points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const link = (url: string, words: string) => (
    <button type="button" className="hover:underline" onClick={() => call('open_website', { url })}>
      {words}
    </button>
  )

  return (
    <div className="max-w-3xl">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full cursor-grab touch-none overflow-hidden rounded-md bg-card select-none active:cursor-grabbing"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <title>Corners of the field. North is up.</title>
        {image && (
          <image href={image} width={WIDTH} height={HEIGHT} x={slide.x} y={slide.y} preserveAspectRatio="none" />
        )}
        {track.length > 1 && (
          <>
            <polyline points={line(track.map(at))} className="fill-none stroke-black/50" strokeWidth={2.5} />
            <polyline points={line(track.map(at))} className="fill-none stroke-[#7fd1ff]/70" strokeWidth={1} />
          </>
        )}
        {outline.length > 2 && (
          <>
            <polygon points={line(outline)} className="fill-none stroke-black/70" strokeWidth={5} />
            <polygon points={line(outline)} className="fill-none stroke-white" strokeWidth={2} />
          </>
        )}
        {corners.map((c, i) => {
          if (!c) return null
          const { x, y } = at(c)
          return (
            <g
              key={i}
              role="button"
              tabIndex={0}
              aria-label={`Corner ${i + 1}. Move it with the arrow keys.`}
              onKeyDown={nudge(i, c)}
              className="cursor-move"
            >
              <circle cx={x} cy={y} r={10} className="fill-white stroke-black" strokeWidth={2} />
              <text x={x} y={y + 4} textAnchor="middle" className="fill-black text-[12px] font-semibold">
                {i + 1}
              </text>
            </g>
          )
        })}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => zoom(0.75)}>
          Zoom in
        </Button>
        <Button size="sm" variant="outline" onClick={() => zoom(-0.75)}>
          Zoom out
        </Button>
        {image && (
          <p className="ml-auto flex gap-3 text-sm text-muted-foreground">
            {link('https://www.mapbox.com/about/maps/', '© Mapbox')}
            {link('https://www.openstreetmap.org/about/', '© OpenStreetMap')}
            {link('https://www.mapbox.com/map-feedback/', 'Improve this map')}
          </p>
        )}
      </div>
      {hasKey === false && (
        <p className="mt-2 text-sm text-muted-foreground">
          For a satellite picture here, add a Mapbox token under Settings, Maps.
        </p>
      )}
      {error && (
        <p role="status" className="mt-2 text-caution">
          The satellite picture did not load. {error.message}
        </p>
      )}
    </div>
  )
}
