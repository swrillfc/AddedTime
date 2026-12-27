import { useQuery } from '@tanstack/react-query'
import { type ReactNode, type SubmitEvent, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Field } from '@/components/form/Field'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { getReferee, type Referee, saveReferee } from '@/db/settings'

function useReferee() {
  const db = useDb()
  return useQuery({ queryKey: ['referee'], queryFn: () => getReferee(db) })
}

function RefereeForm({
  saved,
  onSaved,
  children,
}: {
  saved: Referee
  onSaved?: () => void
  children?: ReactNode
}) {
  const db = useDb()
  const [draft, setDraft] = useState(saved)
  const save = useWrite((referee: Referee) => saveReferee(db, referee))
  const field = (label: string, key: keyof Referee, type: string) => (
    <Field label={label}>
      {(a11y) => (
        <Input
          {...a11y}
          type={type}
          value={draft[key]}
          onChange={(e) => {
            save.reset()
            setDraft({ ...draft, [key]: e.target.value })
          }}
        />
      )}
    </Field>
  )
  return (
    <form
      noValidate
      className="flex max-w-md flex-col gap-4"
      onSubmit={(e: SubmitEvent) => {
        e.preventDefault()
        save.mutate(draft, { onSuccess: onSaved })
      }}
    >
      {field('Your name', 'name', 'text')}
      {field('Your email', 'email', 'email')}
      <p className="text-sm text-muted-foreground">
        Shown among the officials on your match reports. Reports you have already issued keep the name they had.
      </p>
      {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={save.isPending || !draft.name.trim()}>
          Save
        </Button>
        {children}
        <span role="status" className="text-muted-foreground">
          {save.isSuccess && 'Saved.'}
        </span>
      </div>
    </form>
  )
}

export function RefereePage() {
  const { data, error } = useReferee()
  return (
    <section>
      <h2 className="mb-4 text-lg font-semibold">Your Details</h2>
      {error && <ErrorNote what="This could not be read." error={error} />}
      {data && <RefereeForm saved={data} />}
    </section>
  )
}

export function RefereeDialog({ onClose }: { onClose: () => void }) {
  const { data } = useReferee()
  return (
    <Dialog title="Your details" onClose={onClose} dirty>
      {data && (
        <RefereeForm saved={data} onSaved={onClose}>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </RefereeForm>
      )}
    </Dialog>
  )
}
