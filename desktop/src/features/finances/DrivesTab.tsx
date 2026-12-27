import { useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Delete } from '@/components/form/Delete'
import { Action, Actions, Cell, Table } from '@/components/Table'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { addTrips, deleteTrip, listMileageRates, listTrips, matchesWithoutDrive } from '@/db/finances'
import { emptyTrip, rateFor, toTripDraft, type Trip, type TripDraft } from '@/domain/finances'
import { formatDate } from '@/domain/time'
import { count, formatCents } from '@/lib/format'
import { RateDialog, TripDialog } from './dialogs'
import { ShowAll } from './FeesTab'
import { Quiet, Section } from './FinancesPage'
import { useMoney, useYear } from './useFinances'

type Open = { kind: 'trip'; start: TripDraft; id?: number } | { kind: 'rate' } | { kind: 'delete'; trip: Trip } | null

export const miles = (n: number) =>
  `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} ${n === 1 ? 'mile' : 'miles'}`

export function DrivesTab() {
  const db = useDb()
  const [year] = useYear()
  const trips = useMoney(['trips', year], (db) => listTrips(db, year))
  const { data: rates = [] } = useMoney(['mileage rates'], listMileageRates)
  const [open, setOpen] = useState<Open>(null)
  const list = trips.data ?? []
  const standIn = list.some((t) => rateFor(rates, t.trip_date)?.standIn)
  const missing = list.some((t) => !rateFor(rates, t.trip_date))

  return (
    <>
      {trips.error && <ErrorNote what="Your drives could not be read." error={trips.error} />}
      <MissingDrives onAdd={(start) => setOpen({ kind: 'trip', start })} />
      <Section
        title={`Drives in ${year}`}
        total={list.length > 0 && miles(list.reduce((sum, t) => sum + t.miles, 0))}
        action={
          <Button variant="outline" onClick={() => setOpen({ kind: 'trip', start: emptyTrip() })}>
            Add drive
          </Button>
        }
      >
        {(standIn || (missing && rates.length > 0)) && (
          <p role="status" className="mb-3 max-w-prose text-caution">
            {standIn
              ? `No ${year} rate has been added, so these drives use the last one before it. Add the new rate once the IRS sets it.`
              : `Some of these drives are older than the first mileage rate, so they have no deduction yet.`}
          </p>
        )}
        {!list.length && <Quiet>No drives yet.</Quiet>}
        {list.length > 0 && (
          <Table heads={['Date', 'Drive', 'Purpose', 'Miles', 'Deduction']} right={['Miles', 'Deduction']}>
            {list.map((t) => {
              const rate = rateFor(rates, t.trip_date)
              const name = `drive to ${t.destination} on ${formatDate(t.trip_date)}`
              return (
                <tr key={t.id} className="border-b">
                  <Cell className="tabular-nums">{formatDate(t.trip_date)}</Cell>
                  <Cell>{`${t.origin} to ${t.destination}`}</Cell>
                  <Cell>{t.purpose}</Cell>
                  <Cell right>{t.miles.toLocaleString('en-US')}</Cell>
                  <Cell right>
                    {!t.is_deductible
                      ? 'Not deducted'
                      : rate
                        ? formatCents(Math.round((t.miles * rate.mills) / 10))
                        : 'Rate missing'}
                  </Cell>
                  <Actions>
                    <Action
                      name="Edit"
                      of={name}
                      onClick={() => setOpen({ kind: 'trip', start: toTripDraft(t), id: t.id })}
                    />
                    <Action name="Delete" of={name} onClick={() => setOpen({ kind: 'delete', trip: t })} />
                  </Actions>
                </tr>
              )
            })}
          </Table>
        )}
      </Section>

      <Section
        title="Mileage rates"
        action={
          <Button variant="outline" onClick={() => setOpen({ kind: 'rate' })}>
            Add rate
          </Button>
        }
      >
        <Table heads={['From', 'Per mile', 'Announced in']} right={['Per mile']} actions={false}>
          {rates.map((r) => (
            <tr key={r.effective_from} className="border-b">
              <Cell className="tabular-nums">{formatDate(r.effective_from)}</Cell>
              <Cell right>{(r.rate_mills / 10).toFixed(1)}¢</Cell>
              <Cell>{r.source}</Cell>
            </tr>
          ))}
        </Table>
      </Section>

      {open?.kind === 'trip' && <TripDialog {...open} onClose={() => setOpen(null)} />}
      {open?.kind === 'rate' && <RateDialog from={`${year}-01-01`} onClose={() => setOpen(null)} />}
      {open?.kind === 'delete' && (
        <Delete
          name={`the drive to ${open.trip.destination}`}
          remove={() => deleteTrip(db, open.trip.id)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}

function MissingDrives({ onAdd }: { onAdd: (start: TripDraft) => void }) {
  const db = useDb()
  const { data: missing = [] } = useMoney(['missing drives'], matchesWithoutDrive)
  const [all, setAll] = useState(false)
  const add = useWrite((drafts: TripDraft[]) => addTrips(db, drafts))
  const ready = missing.filter((d) => d.miles)
  if (!missing.length) return null
  return (
    <Section
      title="Matches without a drive"
      action={
        ready.length > 0 && (
          <Button disabled={add.isPending} onClick={() => add.mutate(ready)}>
            Log {count(ready.length, 'drive')}
          </Button>
        )
      }
    >
      {ready.length < missing.length && (
        <Quiet>A venue’s round trip fills in the miles. Set it once under Settings, Venues.</Quiet>
      )}
      {add.error && <ErrorNote what="These drives could not be logged." error={add.error} />}
      <Table heads={['Date', 'Venue', 'Matches', 'Miles']} right={['Miles']}>
        {(all ? missing : missing.slice(0, 10)).map((d) => (
          <tr key={`${d.date} ${d.destination}`} className="border-b">
            <Cell className="tabular-nums">{formatDate(d.date)}</Cell>
            <Cell>{d.destination}</Cell>
            <Cell>{d.purpose.replace('Referee: ', '')}</Cell>
            <Cell right>{d.miles}</Cell>
            <Actions>
              <Action
                name="Log drive"
                of=""
                label={`Log drive to ${d.destination} on ${formatDate(d.date)}`}
                onClick={() => onAdd(d)}
              />
            </Actions>
          </tr>
        ))}
      </Table>
      {!all && missing.length > 10 && <ShowAll n={missing.length} onClick={() => setAll(true)} />}
    </Section>
  )
}
