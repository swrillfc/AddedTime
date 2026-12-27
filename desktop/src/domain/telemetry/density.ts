import type { Spot } from './pitch'

/** Every pitch is drawn at this size, so that matches on different ones can be added up. */
export const STANDARD = { length: 105, width: 68, /** Around it, since assistants work off the pitch. */ margin: 6 }
export type Stay = Spot & { seconds: number }
/** Seconds in each square metre, from the bottom left, row by row. */
export type Grid = { cells: Float64Array; columns: number; rows: number }

const COLUMNS = STANDARD.length + 2 * STANDARD.margin
const ROWS = STANDARD.width + 2 * STANDARD.margin
const REACH = 9
const KERNEL = Array.from({ length: 2 * REACH + 1 }, (_, i) => Math.exp(-((i - REACH) ** 2) / (2 * 3 ** 2)))

/** Spreads each cell along a row or column. What would fall off the edge is shared by the rest. */
function blur(from: Float64Array, step: number, along: number, lines: number, lineStep: number): Float64Array {
  const to = new Float64Array(from.length)
  for (let line = 0; line < lines; line++)
    for (let i = 0; i < along; i++) {
      const value = from[line * lineStep + i * step]
      if (!value) continue
      const [first, last] = [Math.max(0, i - REACH), Math.min(along - 1, i + REACH)]
      let total = 0
      for (let j = first; j <= last; j++) total += KERNEL[j - i + REACH]
      for (let j = first; j <= last; j++) to[line * lineStep + j * step] += (value * KERNEL[j - i + REACH]) / total
    }
  return to
}

export function density(stays: Stay[], length: number, width: number): Grid {
  const cells = new Float64Array(COLUMNS * ROWS)
  for (const { x, y, seconds } of stays) {
    // Cell centres are half a metre in. The time is split between the four nearest.
    const u = (x / length) * STANDARD.length + STANDARD.margin - 0.5
    const v = (y / width) * STANDARD.width + STANDARD.margin - 0.5
    const [column, row] = [Math.floor(u), Math.floor(v)]
    if (column < 0 || row < 0 || column >= COLUMNS - 1 || row >= ROWS - 1) continue
    const [right, up] = [u - column, v - row]
    const at = row * COLUMNS + column
    cells[at] += seconds * (1 - right) * (1 - up)
    cells[at + 1] += seconds * right * (1 - up)
    cells[at + COLUMNS] += seconds * (1 - right) * up
    cells[at + COLUMNS + 1] += seconds * right * up
  }
  const across = blur(cells, 1, COLUMNS, ROWS, COLUMNS)
  return { cells: blur(across, COLUMNS, ROWS, COLUMNS, 1), columns: COLUMNS, rows: ROWS }
}

export function addGrids(grids: Grid[]): Grid {
  const sum = density([], 1, 1)
  for (const { cells } of grids) for (let i = 0; i < cells.length; i++) sum.cells[i] += cells[i]
  return sum
}

/** What the strongest colour stands for: a few seconds in one spot should not pale all the rest. */
export function strongest({ cells }: Grid): number {
  const used = cells.filter((c) => c > 0.001).sort()
  return used.length ? used[Math.floor((used.length - 1) * 0.98)] : 0
}

/** The share of the time in each ninth of the pitch, as drawn: top row first, left to right. */
export function ninths(stays: Stay[], length: number, width: number): number[][] {
  const shares = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  let total = 0
  const third = (n: number, of: number) => Math.min(2, Math.max(0, Math.floor((3 * n) / of)))
  for (const { x, y, seconds } of stays) {
    const off = STANDARD.margin
    if (x < -off || y < -off || x > length + off || y > width + off) continue
    shares[2 - third(y, width)][third(x, length)] += seconds
    total += seconds
  }
  return shares.map((row) => row.map((s) => (total ? s / total : 0)))
}
