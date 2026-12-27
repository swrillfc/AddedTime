import { type ReactNode, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { Delete } from '@/components/form/Delete'
import { Action, Actions, Cell, Table } from '@/components/Table'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { deleteFee, feeForMatch, matchMoney, tripForMatch } from '@/db/finances'
import {
  emptyExpense,
  FEE_KINDS,
  FEE_STATUSES,
  type FeeDraft,
  type FeeRow,
  toFeeDraft,
  type TripDraft,
} from '@/domain/finances'
import type { MatchDraft } from '@/domain/matches/match'
import { formatDate } from '@/domain/time'
import { formatCents } from '@/lib/format'
import { ExpenseDialog, FeeDialog, TripDialog } from './dialogs'
import { miles } from './DrivesTab'
import { ExpenseTable } from './ExpensesTab'
import { Quiet, Section } from './FinancesPage'
import { useMoney } from './useFinances'

type Open =
  | { kind: 'fee'; start: FeeDraft; id?: number }
  | { kind: 'trip'; start: TripDraft }
  | { kind: 'expense' }
  | { kind: 'delete'; fee: FeeRow }
  | null

/** What one match paid and cost. */
export function MatchMoney({ id, match }: { id: number; match: MatchDraft }) {
  const db = useDb()
  const { data, error } = useMoney(['match', id], async (db) => ({
    ...(await matchMoney(db, id)),
    newFee: await feeForMatch(db, id),
    newTrip: await tripForMatch(db, id),
  }))
  const [open, setOpen] = useState<Open>(null)
  if (error) return <ErrorNote what="This could not be read." error={error} />
  if (!data) return null
  const name = `${match.home} vs. ${match.away}`
  const add = (label: string, next: Open): ReactNode => (
    <Button variant="outline" onClick={() => setOpen(next)}>
      {label}
    </Button>
  )
  return (
    <>
      <Section title="Fees" action={add('Add fee', { kind: 'fee', start: data.newFee })}>
        {!data.fees.length && <Quiet>No fee yet.</Quiet>}
        {data.fees.length > 0 && (
          <Table heads={['For', 'Status', 'Expected', 'Amount']} right={['Amount']}>
            {data.fees.map((f) => (
              <tr key={f.id} className="border-b">
                <Cell>{FEE_KINDS[f.kind]}</Cell>
                <Cell>
                  {FEE_STATUSES[f.status]}
                  {f.paid_on && <span className="text-muted-foreground tabular-nums"> {formatDate(f.paid_on)}</span>}
                </Cell>
                <Cell className="tabular-nums">{f.expected_on && formatDate(f.expected_on)}</Cell>
                <Cell right>{formatCents(f.amount_cents)}</Cell>
                <Actions>
                  <Action
                    name="Edit"
                    of={FEE_KINDS[f.kind]}
                    onClick={() => setOpen({ kind: 'fee', start: toFeeDraft(f), id: f.id })}
                  />
                  <Action name="Delete" of={FEE_KINDS[f.kind]} onClick={() => setOpen({ kind: 'delete', fee: f })} />
                </Actions>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="Drive" action={data.newTrip && add('Add drive', { kind: 'trip', start: data.newTrip })}>
        {data.trips.map((t) => (
          <p key={t.id} className="flex gap-6">
            <span>{`${t.origin} to ${t.destination}`}</span>
            <span className="tabular-nums">{miles(t.miles)}</span>
          </p>
        ))}
        {!data.trips.length && (
          <Quiet>{data.newTrip ? 'No drive yet.' : 'Choose the field under Details to log the drive.'}</Quiet>
        )}
      </Section>
      <Section title="Expenses" action={add('Add expense', { kind: 'expense' })}>
        {data.expenses.length ? <ExpenseTable expenses={data.expenses} /> : <Quiet>No expenses for this match.</Quiet>}
      </Section>

      {open?.kind === 'fee' && <FeeDialog {...open} of={name} onClose={() => setOpen(null)} />}
      {open?.kind === 'trip' && <TripDialog start={open.start} onClose={() => setOpen(null)} />}
      {open?.kind === 'expense' && (
        <ExpenseDialog start={emptyExpense(match.date, { matchId: id })} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'delete' && (
        <Delete
          name={`this ${FEE_KINDS[open.fee.kind].toLowerCase()}`}
          remove={() => deleteFee(db, open.fee.id)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
