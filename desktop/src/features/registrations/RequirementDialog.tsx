import { type SubmitEvent, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Field, useFocusOnError } from '@/components/form/Field'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { saveRequirement } from '@/db/registrations'
import { emptyRequirement, type Requirement, type RequirementDraft } from '@/domain/registrations'
import { Files } from '@/features/finances/Files'
import { Checks } from './Checks'
import { useRegistrations } from './useRegistrations'

const startingDraft = (q?: Requirement): RequirementDraft =>
  q
    ? {
        name: q.name,
        expiresOn: q.expires_on ?? '',
        website: q.website ?? '',
        notes: q.notes ?? '',
        registrationIds: q.registrationIds,
      }
    : emptyRequirement()

export function RequirementDialog({ requirement, onClose }: { requirement?: Requirement; onClose: () => void }) {
  const db = useDb()
  const save = useWrite((d: RequirementDraft) => saveRequirement(db, d, requirement?.id))
  const [draft, setDraft] = useState(() => startingDraft(requirement))
  const [dirty, setDirty] = useState(false)
  const form = useFocusOnError(save.data)
  const errors = save.data && !save.data.ok ? save.data.errors : {}
  const { data: registrations = [] } = useRegistrations()

  const change = (part: Partial<RequirementDraft>) => {
    setDirty(true)
    setDraft((d) => ({ ...d, ...part }))
  }
  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    if (save.isPending) return
    const result = await save.mutateAsync(draft).catch(() => null) // shown below
    if (result?.ok) onClose()
  }
  const input = (label: string, key: Exclude<keyof RequirementDraft, 'registrationIds'>) => (
    <Field label={label} error={errors[key]} required={key === 'name'}>
      {(a11y) => (
        <Input
          {...a11y}
          type={key === 'expiresOn' ? 'date' : 'text'}
          value={draft[key]}
          onChange={(e) => change({ [key]: e.target.value })}
          autoComplete="off"
        />
      )}
    </Field>
  )

  return (
    <Dialog title={`${requirement ? 'Edit' : 'Add'} requirement`} onClose={onClose} dirty={dirty}>
      <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {input('Requirement', 'name')}
        {input('Expires', 'expiresOn')}
        <Checks
          legend="Counts towards"
          choices={registrations.filter((r) => !r.archived || draft.registrationIds.includes(r.id))}
          chosen={draft.registrationIds}
          empty="Add a registration first."
          onChange={(registrationIds) => change({ registrationIds })}
        />
        {input('Website', 'website')}
        {input('Notes', 'notes')}
        {requirement && <Files owner={{ requirement: requirement.id }} title="Certificates" />}
        {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
