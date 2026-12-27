import { useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Delete } from '@/components/form/Delete'
import { Action, Actions, Cell, Table } from '@/components/Table'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { addFees, deleteFee, feeForMatch, listFees, matchesWithoutFee, type MissingFee } from '@/db/finances'
import {
  emptyFee,
  FEE_KINDS,
  FEE_STATUSES,
  type FeeDraft,
  feeName,
  type FeeRow,
  feeState,
  toFeeDraft,
} from '@/domain/finances'
import { today } from '@/domain/registrations'
import { formatDate } from '@/domain/time'
import { count, formatCents } from '@/lib/format'
import { FeeDialog, PaidDialog } from './dialogs'
import { Quiet, Section } from './FinancesPage'
import { useMoney, useYear } from './useFinances'

type Open =
  | { kind: 'fee'; start: FeeDraft; id?: number; of?: string }
  | { kind: 'paid'; ids: number[] }
  | { kind: 'delete'; fee: FeeRow }
  | null

export function FeesTab() {
  const db = useDb()
  const [year] = useYear()
  const fees = useMoney(['fees'], listFees)
  const [open, setOpen] = useState<Open>(null)
  const [chosen, setChosen] = useState<number[]>([])
  if (fees.error) return <ErrorNote what="Your fees could not be read." error={fees.error} />
  if (!fees.data) return null

  const now = today()
  const waiting = fees.data.filter((f) => f.status === 'pending' || f.status === 'disputed')
  const received = fees.data
    .filter((f) => f.paid_on?.startsWith(`${year}-`))
    .sort((a, b) => b.paid_on!.localeCompare(a.paid_on!))
  const writtenOff = fees.data.filter((f) => f.status === 'written_off' && !f.paid_on)
  const owed = (list: FeeRow[]) => list.reduce((sum, f) => sum + feeState(f, now).owed, 0)
  const picked = waiting.filter((f) => chosen.includes(f.id))

  const buttons = (f: FeeRow) => (
    <Actions>
      <Action
        name="Edit"
        of={feeName(f)}
        onClick={() => setOpen({ kind: 'fee', start: toFeeDraft(f), id: f.id, of: f.home ? feeName(f) : undefined })}
      />
      <Action name="Delete" of={feeName(f)} onClick={() => setOpen({ kind: 'delete', fee: f })} />
    </Actions>
  )

  return (
    <>
      <Section
        title="Waiting for payment"
        total={waiting.length > 0 && formatCents(owed(waiting))}
        action={
          <>
            {picked.length > 0 && (
              <Button onClick={() => setOpen({ kind: 'paid', ids: picked.map((f) => f.id) })}>
                Mark {picked.length} paid
              </Button>
            )}
            <Button variant="outline" onClick={() => setOpen({ kind: 'fee', start: emptyFee({ kind: 'other' }) })}>
              Add other income
            </Button>
          </>
        }
      >
        {!waiting.length && <Quiet>Nothing is waiting for payment.</Quiet>}
        {waiting.length > 0 && (
          <>
            <label className="mb-2 flex items-center gap-2 text-muted-foreground">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={picked.length === waiting.length}
                onChange={(e) => setChosen(e.target.checked ? waiting.map((f) => f.id) : [])}
              />
              Select all
            </label>
            <Table heads={['Fee', 'Match date', 'Expected', 'Owed']} right={['Owed']}>
              {waiting.map((f) => {
                const { owed, late } = feeState(f, now)
                return (
                  <tr key={f.id} className="border-b">
                    <Cell>
                      <label className="flex items-baseline gap-2">
                        <input
                          type="checkbox"
                          className="size-4 shrink-0 translate-y-0.5 accent-primary"
                          checked={chosen.includes(f.id)}
                          onChange={(e) =>
                            setChosen(e.target.checked ? [...chosen, f.id] : chosen.filter((c) => c !== f.id))
                          }
                        />
                        <FeeWords fee={f} />
                      </label>
                    </Cell>
                    <Cell className="tabular-nums">{f.date && formatDate(f.date)}</Cell>
                    <Cell className="tabular-nums">
                      {f.expected_on && formatDate(f.expected_on)} {late && <span className="text-caution">late</span>}
                    </Cell>
                    <Cell right>
                      {formatCents(owed)}
                      {!!f.paid_cents && (
                        <p className="text-sm text-muted-foreground">of {formatCents(f.amount_cents)}</p>
                      )}
                    </Cell>
                    {buttons(f)}
                  </tr>
                )
              })}
            </Table>
          </>
        )}
      </Section>

      <MissingFees
        onAdd={async (m) => setOpen({ kind: 'fee', start: await feeForMatch(db, m.id), of: `${m.home} vs. ${m.away}` })}
      />

      <Section
        title={`Received in ${year}`}
        total={received.length > 0 && formatCents(received.reduce((sum, f) => sum + (f.paid_cents ?? 0), 0))}
      >
        {!received.length && <Quiet>Nothing yet.</Quiet>}
        {received.length > 0 && (
          <Table heads={['Fee', 'Paid on', 'Through', 'Reference', 'Received']} right={['Received']}>
            {received.map((f) => (
              <tr key={f.id} className="border-b">
                <Cell>
                  <FeeWords fee={f} />
                </Cell>
                <Cell className="tabular-nums">{formatDate(f.paid_on!)}</Cell>
                <Cell>{f.platform}</Cell>
                <Cell>{f.payout_ref}</Cell>
                <Cell right>{formatCents(f.paid_cents ?? 0)}</Cell>
                {buttons(f)}
              </tr>
            ))}
          </Table>
        )}
      </Section>

      {writtenOff.length > 0 && (
        <Section title="Written off">
          <Table heads={['Fee', 'Match date', 'Amount']} right={['Amount']}>
            {writtenOff.map((f) => (
              <tr key={f.id} className="border-b text-muted-foreground">
                <Cell>{feeName(f)}</Cell>
                <Cell className="tabular-nums">{f.date && formatDate(f.date)}</Cell>
                <Cell right>{formatCents(f.amount_cents)}</Cell>
                {buttons(f)}
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {open?.kind === 'fee' && <FeeDialog {...open} onClose={() => setOpen(null)} />}
      {open?.kind === 'paid' && (
        <PaidDialog
          ids={open.ids}
          total={owed(waiting.filter((f) => open.ids.includes(f.id)))}
          onSaved={() => setChosen([])}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'delete' && (
        <Delete
          name={`the fee for ${feeName(open.fee)}`}
          remove={() => deleteFee(db, open.fee.id)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}

function FeeWords({ fee }: { fee: FeeRow }) {
  const extra = [
    fee.kind !== 'game' && feeName(fee) !== FEE_KINDS[fee.kind] && FEE_KINDS[fee.kind],
    fee.league,
    fee.status === 'disputed' && FEE_STATUSES.disputed,
    !fee.is_taxable && 'Not taxable',
  ].filter(Boolean)
  return (
    <span>
      {feeName(fee)}
      {extra.length > 0 && <span className="block text-sm text-muted-foreground">{extra.join(', ')}</span>}
    </span>
  )
}

function MissingFees({ onAdd }: { onAdd: (match: MissingFee) => void }) {
  const db = useDb()
  const { data: missing = [] } = useMoney(['missing fees'], matchesWithoutFee)
  const [all, setAll] = useState(false)
  const add = useWrite((ids: number[]) => addFees(db, ids))
  const ready = missing.filter((m) => m.suggested !== null)
  if (!missing.length) return null
  return (
    <Section
      title="Matches without a fee"
      action={
        ready.length > 0 && (
          <Button disabled={add.isPending} onClick={() => add.mutate(ready.map((m) => m.id))}>
            Add {count(ready.length, 'fee')} from your pay rates
          </Button>
        )
      }
    >
      {!ready.length && (
        <Quiet>Add what each league pays under Pay rates, and these fees can be filled in for you.</Quiet>
      )}
      {add.error && <ErrorNote what="These fees could not be added." error={add.error} />}
      <Table heads={['Match', 'Date', 'Pay rate']} right={['Pay rate']}>
        {(all ? missing : missing.slice(0, 10)).map((m) => (
          <tr key={m.id} className="border-b">
            <Cell>{`${m.home} vs. ${m.away}`}</Cell>
            <Cell className="tabular-nums">{formatDate(m.date)}</Cell>
            <Cell right>{m.suggested !== null && formatCents(m.suggested)}</Cell>
            <Actions>
              <Action
                name="Add fee"
                of={`${m.home} vs. ${m.away}`}
                label={`Add fee for ${m.home} vs. ${m.away}`}
                onClick={() => onAdd(m)}
              />
            </Actions>
          </tr>
        ))}
      </Table>
      {!all && missing.length > 10 && <ShowAll n={missing.length} onClick={() => setAll(true)} />}
    </Section>
  )
}

export const ShowAll = ({ n, onClick }: { n: number; onClick: () => void }) => (
  <Button variant="ghost" className="mt-2" onClick={onClick}>
    Show all {n.toLocaleString('en-US')}
  </Button>
)
