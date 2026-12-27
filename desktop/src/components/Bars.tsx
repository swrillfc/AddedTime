import type { Tally } from '@/domain/dashboard'

/** Counts as bars. Every bar carries its number, so nothing depends on reading lengths. */
export function Bars({ tallies, all }: { tallies: Tally[]; /** Every row, not only the first few. */ all?: boolean }) {
  const shown = !all && tallies.length > 8 ? tallies.slice(0, 7) : tallies
  const rest = tallies.slice(shown.length)
  const rows = rest.length
    ? [...shown, { name: `${rest.length} others`, n: rest.reduce((sum, t) => sum + t.n, 0) }]
    : shown
  const most = Math.max(...rows.map((t) => t.n))
  return (
    <table className="w-full">
      <tbody>
        {rows.map(({ name, n }) => (
          <tr key={name}>
            <th scope="row" className="w-44 py-1.5 pr-4 text-left font-normal break-words">
              {name}
            </th>
            <td className="py-1.5">
              <div className="flex items-center gap-2">
                {n > 0 && (
                  <div
                    aria-hidden
                    className="h-3.5 min-w-1 rounded-r bg-input"
                    style={{ width: `calc((100% - 3rem) * ${n / most})` }}
                  />
                )}
                <span className="tabular-nums">{n.toLocaleString('en-US')}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
