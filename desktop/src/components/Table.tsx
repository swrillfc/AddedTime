import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** A list with buttons at the end of each row, which stay in view when it scrolls sideways. */
export function Table({
  heads,
  right = [],
  actions = true,
  children,
}: {
  heads: string[]
  /** Headings of columns with amounts. */
  right?: string[]
  actions?: boolean
  children: ReactNode
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="text-sm text-muted-foreground">
          <tr className="border-b">
            {heads.map((h) => (
              <th key={h} className={cn('py-2 pr-6 font-medium whitespace-nowrap', right.includes(h) && 'text-right')}>
                {h}
              </th>
            ))}
            {actions && (
              <th className="sticky right-0 bg-background py-2">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export const Cell = ({ right, className, children }: { right?: boolean; className?: string; children?: ReactNode }) => (
  <td className={cn('max-w-72 py-2 pr-6 break-words', right && 'text-right whitespace-nowrap tabular-nums', className)}>
    {children}
  </td>
)

export const Actions = ({ children }: { children: ReactNode }) => (
  <td className="sticky right-0 bg-background py-1.5 pl-3 text-right whitespace-nowrap">{children}</td>
)

export function Action(props: { name: string; of: string; label?: string; disabled?: boolean; onClick: () => void }) {
  const { name, of, label = `${name} ${of}`, disabled, onClick } = props
  return (
    <Button size="sm" variant="ghost" aria-label={label} disabled={disabled} onClick={onClick}>
      {name}
    </Button>
  )
}
