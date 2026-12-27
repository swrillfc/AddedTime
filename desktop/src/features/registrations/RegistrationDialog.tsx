import { type SubmitEvent, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Field, useFocusOnError } from '@/components/form/Field'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { removeTerm, renewRegistration, saveRegistration } from '@/db/registrations'
import { emptyRegistration, nextTerm, type Registration, type RegistrationDraft, toDraft } from '@/domain/registrations'
import { formatDate } from '@/domain/time'
import { Files } from '@/features/finances/Files'
import { useTaxonomy } from '@/features/settings/useTaxonomy'
import { formatCents } from '@/lib/format'
import { Checks } from './Checks'
import { useRegistrations } from './useRegistrations'

/** Adds, edits, or with `renew` starts the next period of a registration. */
export function RegistrationDialog({
  registration,
  renew = false,
  onClose,
}: {
  registration?: Registration
  renew?: boolean
  onClose: () => void
}) {
  const db = useDb()
  const id = registration?.id
  const save = useWrite((d: RegistrationDraft) =>
    renew ? renewRegistration(db, d, id!) : saveRegistration(db, d, id),
  )
  const [draft, setDraft] = useState(() => {
    const now = registration ? toDraft(registration) : emptyRegistration()
    return renew ? nextTerm(now) : now
  })
  const [dirty, setDirty] = useState(false)
  const form = useFocusOnError(save.data)
  const errors = save.data && !save.data.ok ? save.data.errors : {}
  const { data: leagues = [] } = useTaxonomy('leagues', true).rows

  const change = (part: Partial<RegistrationDraft>) => {
    setDirty(true)
    setDraft((d) => ({ ...d, ...part }))
  }
  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    if (save.isPending) return
    const result = await save.mutateAsync(draft).catch(() => null) // shown below
    if (result?.ok) onClose()
  }

  const input = (label: string, key: Exclude<keyof RegistrationDraft, 'leagueIds'>, type: 'text' | 'date' = 'text') => (
    <Field label={label} error={errors[key]} required={key === 'name' || (renew && key === 'expiresOn')}>
      {(a11y) => (
        <Input {...a11y} type={type} value={draft[key]} onChange={(e) => change({ [key]: e.target.value })} autoComplete="off" />
      )}
    </Field>
  )

  return (
    <Dialog
      title={renew ? `Renew ${registration?.name}` : `${registration ? 'Edit' : 'Add'} registration`}
      onClose={onClose}
      dirty={dirty}
    >
      <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {renew && (
          <p className="text-muted-foreground">Check the new dates. The period that ends is kept as history.</p>
        )}
        {!renew && input('Association', 'name')}
        <div className="grid grid-cols-2 gap-4">
          {input('Starts', 'startsOn', 'date')}
          {input('Expires', 'expiresOn', 'date')}
          {input('Renewal opens', 'renewFrom', 'date')}
          {input('Lasts (months)', 'termMonths')}
          {input('Member number', 'member_no')}
          {input('Grade or level', 'grade')}
          {input('Fee ($)', 'fee')}
          {!renew && input('Website', 'website')}
        </div>
        {!renew && (
          <>
            <Checks
              legend="Needed for these leagues"
              choices={leagues
                .filter((l) => !l.archived || draft.leagueIds.includes(l.id))
                .map((l) => ({ id: l.id, name: String(l.name) }))}
              chosen={draft.leagueIds}
              empty="No leagues yet. Add them in Settings."
              onChange={(leagueIds) => change({ leagueIds })}
            />
            {input('Notes', 'notes')}
            {id !== undefined && <Files owner={{ registration: id }} title="Certificates and cards" />}
            {id !== undefined && <Earlier id={id} />}
          </>
        )}
        {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {renew ? 'Renew' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function Earlier({ id }: { id: number }) {
  const db = useDb()
  const terms = useRegistrations().data?.find((r) => r.id === id)?.terms ?? []
  const remove = useWrite((term: number) => removeTerm(db, term))
  if (!terms.length) return null
  return (
    <section aria-label="Earlier periods">
      <h3 className="mb-1.5">Earlier periods</h3>
      <ul>
        {terms.map((t) => {
          const dates = [t.starts_on, t.expires_on].filter((d) => d !== null).map(formatDate).join(' to ')
          return (
            <li key={t.id} className="flex items-center gap-4 border-t py-1 text-muted-foreground">
              <span className="tabular-nums">{dates || 'No dates'}</span>
              <span>{t.grade}</span>
              <span className="ml-auto tabular-nums">{t.fee_cents !== null && formatCents(t.fee_cents)}</span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${dates || 'the period without dates'}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(t.id)}
              >
                Remove
              </Button>
            </li>
          )
        })}
      </ul>
      {remove.error && <ErrorNote what="This could not be removed." error={remove.error} />}
    </section>
  )
}
