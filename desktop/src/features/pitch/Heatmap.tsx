import { useEffect, useRef } from 'react'
import { type Grid, STANDARD, strongest } from '@/domain/telemetry/density'
import { cn } from '@/lib/utils'

const { length: L, width: W, margin: M } = STANDARD
type Rgb = [number, number, number]
const RAMP: Rgb[] = [
  [204, 227, 253],
  [157, 200, 247],
  [51, 140, 237],
  [23, 87, 172],
  [14, 61, 126],
]
const DARK_RAMP = RAMP.toReversed()

/** The most time is the colour furthest from the background, and none is no colour. */
function Heat({ grid, ramp, className }: { grid: Grid; ramp: Rgb[]; className: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const { cells, columns, rows } = grid
    const picture = context.createImageData(columns, rows)
    const most = strongest(grid)
    cells.forEach((seconds, i) => {
      const share = most ? Math.min(1, seconds / most) : 0
      const at = share * (ramp.length - 1)
      const [low, high] = [ramp[Math.floor(at)], ramp[Math.ceil(at)]]
      // The grid starts at the bottom left, a picture at the top left.
      const pixel = 4 * ((rows - 1 - Math.floor(i / columns)) * columns + (i % columns))
      low.forEach((c, j) => (picture.data[pixel + j] = c + (high[j] - c) * (at % 1)))
      picture.data[pixel + 3] = 255 * Math.min(1, share * 5)
    })
    context.putImageData(picture, 0, 0)
  }, [grid, ramp])
  return (
    <canvas
      ref={canvas}
      aria-hidden
      width={grid.columns}
      height={grid.rows}
      className={cn('absolute inset-0 size-full', className)}
    />
  )
}

export function Heatmap({ grid, label }: { grid: Grid; label: string }) {
  return (
    <figure className="max-w-3xl">
      <div className="relative rounded-md bg-card" style={{ aspectRatio: `${L + 2 * M} / ${W + 2 * M}` }}>
        <Heat grid={grid} ramp={RAMP} className="dark:hidden" />
        <Heat grid={grid} ramp={DARK_RAMP} className="hidden dark:block" />
        <svg
          role="img"
          aria-label={label}
          viewBox={`${-M} ${-M} ${L + 2 * M} ${W + 2 * M}`}
          className="absolute inset-0 size-full fill-none stroke-foreground/70"
          strokeWidth={0.25}
        >
          <Lines />
        </svg>
      </div>
      <figcaption className="mt-2 flex items-center gap-3 text-sm text-muted-foreground">
        Less time
        <span aria-hidden className="h-2 w-32 rounded-sm" style={{ background: 'var(--heat)' }} />
        More time
      </figcaption>
    </figure>
  )
}

/** The markings of the Laws of the Game, in metres. */
function Lines() {
  const end = (
    <>
      <rect x={0} y={W / 2 - 20.16} width={16.5} height={40.32} />
      <rect x={0} y={W / 2 - 9.16} width={5.5} height={18.32} />
      <rect x={-2} y={W / 2 - 3.66} width={2} height={7.32} />
      <circle cx={11} cy={W / 2} r={0.2} />
      <path d={`M16.5 ${W / 2 - 7.31}A9.15 9.15 0 0 1 16.5 ${W / 2 + 7.31}`} />
    </>
  )
  return (
    <>
      <rect x={0} y={0} width={L} height={W} />
      <line x1={L / 2} x2={L / 2} y1={0} y2={W} />
      <circle cx={L / 2} cy={W / 2} r={9.15} />
      <circle cx={L / 2} cy={W / 2} r={0.2} />
      {end}
      <g transform={`rotate(180 ${L / 2} ${W / 2})`}>{end}</g>
    </>
  )
}

const ROWS = ['Top', 'Middle', 'Bottom']
const COLUMNS = ['Left', 'Centre', 'Right']

/** The same in numbers. */
export function Ninths({ shares }: { shares: number[][] }) {
  return (
    <table className="mt-4 text-left">
      <caption className="mb-1 text-left text-sm text-muted-foreground">
        Share of your time in each part of the pitch, as drawn
      </caption>
      <thead className="text-sm text-muted-foreground">
        <tr>
          <td />
          {COLUMNS.map((c) => (
            <th key={c} scope="col" className="px-4 py-1 text-right font-medium">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {shares.map((row, i) => (
          <tr key={ROWS[i]} className="border-t">
            <th scope="row" className="py-1 pr-2 font-normal text-muted-foreground">
              {ROWS[i]}
            </th>
            {row.map((share, j) => (
              <td key={COLUMNS[j]} className="px-4 py-1 text-right tabular-nums">
                {Math.round(share * 100)}%
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
