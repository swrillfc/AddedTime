import { type PointerEvent, useState } from 'react'
import type { Span } from '@/domain/telemetry/movement'

const WIDTH = 760
const HEIGHT = 170
const LEFT = 44
const BOTTOM = 24
const TOP = 12
const INNER = WIDTH - LEFT - 8

/** Round figures for an axis, from at or under the least to at or over the most. */
export function ticks(least: number, most: number): number[] {
  const rough = (most - least || 1) / 3
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough)!
  const first = Math.floor(least / step)
  const last = Math.max(first + 1, Math.ceil(most / step))
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)))
}

function useNearest(n: number) {
  const [at, setAt] = useState<number | null>(null)
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * WIDTH
    setAt(Math.min(n - 1, Math.max(0, Math.floor(((x - LEFT) / INNER) * n))))
  }
  return { at: at !== null && at < n ? at : null, on: { onPointerMove, onPointerLeave: () => setAt(null) } }
}

function Frame({ marks, y, format }: { marks: number[]; y: (v: number) => number; format: (v: number) => string }) {
  return marks.map((m) => (
    <g key={m}>
      <line x1={LEFT} x2={WIDTH - 8} y1={y(m)} y2={y(m)} className="stroke-border" />
      <text x={LEFT - 8} y={y(m) + 4} textAnchor="end" className="fill-muted-foreground text-[12px] tabular-nums">
        {format(m)}
      </text>
    </g>
  ))
}

const scale = (marks: number[]) => {
  const [least, most] = [marks[0], marks.at(-1)!]
  return (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - (v - least) / (most - least))
}

/** One measure, minute by minute. Time outside play is shaded. */
export function MinuteChart({
  title,
  unit,
  values,
  kickoff,
  play,
  fromZero,
  digits = 0,
}: {
  title: string
  unit: string
  /** One for each minute since the recording started. */
  values: (number | null)[]
  /** Both in minutes into the recording. */
  kickoff: number
  play: Span[]
  fromZero?: boolean
  digits?: number
}) {
  const { at, on } = useNearest(values.length)
  const known = values.filter((v) => v !== null)
  if (!known.length) return null
  const marks = ticks(fromZero ? 0 : Math.min(...known), Math.max(...known))
  const y = scale(marks)
  const x = (minute: number) => LEFT + (minute / values.length) * INNER
  let path = ''
  values.forEach((v, i) => {
    if (v !== null) path += `${i && values[i - 1] !== null ? 'L' : 'M'}${x(i + 0.5).toFixed(1)} ${y(v).toFixed(1)}`
  })
  const from = Math.ceil(-kickoff / 15) * 15
  const quarters = Array.from({ length: 40 }, (_, i) => from + i * 15).filter((m) => kickoff + m <= values.length)
  const minute = (i: number) => Math.round(i - kickoff)
  return (
    <figure className="max-w-3xl">
      <figcaption className="mb-1 flex justify-between">
        <span>
          <span className="font-medium">{title}</span> <span className="text-muted-foreground">{unit}</span>
        </span>
        <span className="text-muted-foreground tabular-nums">
          {at !== null &&
            `Minute ${minute(at)}: ${values[at] === null ? 'no reading' : `${values[at].toFixed(digits)} ${unit}`}`}
        </span>
      </figcaption>
      <svg
        role="img"
        aria-label={`${title}, from ${Math.min(...known).toFixed(digits)} to ${Math.max(...known).toFixed(digits)} ${unit}`}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full"
        {...on}
      >
        {play.map(([a, b]) => (
          <rect
            key={a}
            x={x(a)}
            width={Math.max(0, x(b) - x(a))}
            y={TOP}
            height={HEIGHT - TOP - BOTTOM}
            className="fill-card"
          />
        ))}
        <Frame marks={marks} y={y} format={(m) => m.toFixed(marks.some((n) => n % 1) ? 1 : 0)} />
        {quarters.map((m) => (
          <text
            key={m}
            x={x(kickoff + m)}
            y={HEIGHT - 6}
            textAnchor="middle"
            className="fill-muted-foreground text-[12px]"
          >
            {m}
          </text>
        ))}
        <path
          d={path}
          className="fill-none stroke-foreground"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {at !== null && (
          <>
            <line x1={x(at + 0.5)} x2={x(at + 0.5)} y1={TOP} y2={HEIGHT - BOTTOM} className="stroke-input" />
            {values[at] !== null && (
              <circle
                cx={x(at + 0.5)}
                cy={y(values[at])}
                r={4}
                className="fill-foreground stroke-background"
                strokeWidth={2}
              />
            )}
          </>
        )}
      </svg>
    </figure>
  )
}

/** One column for each match, oldest first. */
export function MatchColumns({
  title,
  items,
  format,
}: {
  title: string
  items: { key: number; name: string; value: number | null }[]
  format: (v: number) => string
}) {
  const { at, on } = useNearest(items.length)
  const known = items.flatMap((i) => i.value ?? [])
  if (!known.length) return null
  const marks = ticks(0, Math.max(...known))
  const y = scale(marks)
  const room = INNER / items.length
  const wide = Math.min(28, Math.max(1, room - 2))
  const shown = at === null ? null : items[at]
  return (
    <figure className="max-w-3xl">
      <figcaption className="mb-1 min-h-6 text-muted-foreground tabular-nums">
        {shown && `${shown.name}: ${shown.value === null ? 'no reading' : format(shown.value)}`}
      </figcaption>
      <svg
        role="img"
        aria-label={`${title}, one column for each match`}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full"
        {...on}
      >
        <Frame marks={marks} y={y} format={(m) => String(m)} />
        {items.map(({ key, value }, i) => {
          if (!value) return null
          const x = LEFT + i * room + (room - wide) / 2
          const r = Math.min(4, wide / 2)
          return (
            <path
              key={key}
              d={`M${x} ${y(0)}V${y(value) + r}q0 ${-r} ${r} ${-r}h${wide - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z`}
              className={at === i ? 'fill-foreground' : 'fill-input'}
            />
          )
        })}
      </svg>
    </figure>
  )
}
