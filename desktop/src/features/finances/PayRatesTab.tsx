import { useState } from 'react'
import { useDb } from '@/app/DbGate'
import { Delete } from '@/components/form/Delete'
import { Action, Actions, Cell, Table } from '@/components/Table'
import { Button } from '@/components/ui/button'
import { deletePayRate, listPayRates } from '@/db/finances'
import { ALWAYS, type PayRate } from '@/domain/finances'
import { formatDate } from '@/domain/time'
import { formatCents } from '@/lib/format'
import { PayRateDialog } from './dialogs'
import { Quiet, Section } from './FinancesPage'
import { useMoney } from './useFinances'

export function PayRatesTab() {
  const db = useDb()
  const { data = [] } = useMoney(['pay rates'], listPayRates)
  const [open, setOpen] = useState<{ kind: 'edit' | 'delete'; rate?: PayRate } | null>(null)
  return (
    <Section title="Pay rates" action={<Button onClick={() => setOpen({ kind: 'edit' })}>Add pay rate</Button>}>
      <Quiet>
        What you are paid for a match. When several fit, the one that says the most about the match is used. Fees you
        have already added never change.
      </Quiet>
      {data.length > 0 && (
        <div className="mt-4">
          <Table heads={['League', 'Age group', 'Role', 'From', 'Until', 'Amount']} right={['Amount']}>
            {data.map((r) => {
              const name = [r.league ?? 'any league', r.ageGroup, r.role].filter(Boolean).join(', ')
              return (
                <tr key={r.id} className="border-b">
                  <Cell>{r.league ?? 'Any'}</Cell>
                  <Cell>{r.ageGroup ?? 'Any'}</Cell>
                  <Cell>{r.role ?? 'Any'}</Cell>
                  <Cell className="tabular-nums">{r.effective_from !== ALWAYS && formatDate(r.effective_from)}</Cell>
                  <Cell className="tabular-nums">{r.effective_to && formatDate(r.effective_to)}</Cell>
                  <Cell right>{formatCents(r.amount_cents)}</Cell>
                  <Actions>
                    <Action name="Edit" of={`rate for ${name}`} onClick={() => setOpen({ kind: 'edit', rate: r })} />
                    <Action
                      name="Delete"
                      of={`rate for ${name}`}
                      onClick={() => setOpen({ kind: 'delete', rate: r })}
                    />
                  </Actions>
                </tr>
              )
            })}
          </Table>
        </div>
      )}
      {open?.kind === 'edit' && <PayRateDialog rate={open.rate} onClose={() => setOpen(null)} />}
      {open?.kind === 'delete' && (
        <Delete name="this pay rate" remove={() => deletePayRate(db, open.rate!.id)} onClose={() => setOpen(null)} />
      )}
    </Section>
  )
}
