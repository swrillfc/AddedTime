import { invoke } from '@tauri-apps/api/core'
import { type ReactNode, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useDb } from '@/app/DbGate'
import { Page } from '@/app/Shell'
import { useWrite } from '@/app/useWrite'
import { DeleteOrArchive } from '@/components/form/DeleteOrArchive'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Switch } from '@/components/ui/switch'
import { deleteRegistration, deleteRequirement, setRegistrationArchived } from '@/db/registrations'
import { dueIn, type Registration, type Requirement, today } from '@/domain/registrations'
import { formatDate } from '@/domain/time'
import { count } from '@/lib/format'
import { cn } from '@/lib/utils'
import { RegistrationDialog } from './RegistrationDialog'
import { DueWords } from './Renewals'
import { RequirementDialog } from './RequirementDialog'
import { useRegistrations, useRequirements } from './useRegistrations'

type Open =
  | { kind: 'add' | 'add requirement' }
  | { kind: 'edit' | 'renew' | 'delete'; registration: Registration }
  | { kind: 'edit requirement' | 'delete requirement'; requirement: Requirement }
  | null

export function RegistrationsPage() {
  const db = useDb()
  const [open, setOpen] = useState<Open>(null)
  const [showArchived, setShowArchived] = useState(false)
  const registrations = useRegistrations()
  const requirements = useRequirements()
  const archive = useWrite(({ id, archived }: { id: number; archived: boolean }) =>
    setRegistrationArchived(db, id, archived),
  )
  const visit = useMutation({ mutationFn: (url: string) => invoke('open_website', { url }), networkMode: 'always' })
  const close = () => setOpen(null)

  const all = registrations.data ?? []
  const shown = all.filter((r) => showArchived || !r.archived)
  const nameOf = (id: number) => all.find((r) => r.id === id)?.name
  const error = registrations.error ?? requirements.error

  const website = (item: { name: string; website: string | null }) =>
    item.website && <Action name="Website" of={item.name} label={`Website of ${item.name}`} onClick={() => visit.mutate(item.website!)} />

  return (
    <Page title="Registrations" action={<Button onClick={() => setOpen({ kind: 'add' })}>Add registration</Button>}>
      {error && <ErrorNote what="Your registrations could not be read." error={error} />}
      {archive.error && <ErrorNote what="This could not be changed." error={archive.error} />}
      {visit.error && <ErrorNote what="The website could not be opened." error={visit.error} />}
      {registrations.data?.length === 0 && (
        <p className="mb-10 max-w-prose text-muted-foreground">
          Add each association you register with and when it expires. The dashboard then reminds you from 60 days before.
        </p>
      )}
      {all.some((r) => r.archived) && (
        <label className="mb-4 flex items-center gap-2 text-muted-foreground">
          <Switch checked={showArchived} onCheckedChange={setShowArchived} />
          Show archived
        </label>
      )}
      {shown.length > 0 && (
        <Table heads={['Association', 'Member number', 'Grade', 'Expires']}>
          {shown.map((r) => (
            <tr key={r.id} className={cn('border-b', r.archived && 'text-muted-foreground')}>
              <td className="max-w-72 py-2 pr-6 break-words">{r.name}</td>
              <td className="max-w-48 py-2 pr-6 break-words">{r.member_no}</td>
              <td className="max-w-48 py-2 pr-6 break-words">{r.grade}</td>
              <Expires item={r} quiet={!!r.archived} />
              <Actions>
                {website(r)}
                {!r.archived && (
                  <Action name="Renew" of={r.name} onClick={() => setOpen({ kind: 'renew', registration: r })} />
                )}
                <Action name="Edit" of={r.name} onClick={() => setOpen({ kind: 'edit', registration: r })} />
                <Action
                  name={r.archived ? 'Restore' : 'Archive'}
                  of={r.name}
                  disabled={archive.isPending}
                  onClick={() => archive.mutate({ id: r.id, archived: !r.archived })}
                />
                <Action name="Delete" of={r.name} onClick={() => setOpen({ kind: 'delete', registration: r })} />
              </Actions>
            </tr>
          ))}
        </Table>
      )}

      <section aria-labelledby="requirements" className="mt-12">
        <header className="mb-3 flex items-center gap-6">
          <h2 id="requirements" className="mr-auto text-lg font-semibold">
            Requirements
          </h2>
          <Button variant="outline" onClick={() => setOpen({ kind: 'add requirement' })}>
            Add requirement
          </Button>
        </header>
        {requirements.data?.length === 0 && (
          <p className="max-w-prose text-muted-foreground">
            Courses, background checks and fitness tests, each with its own expiry. One can count towards several
            registrations.
          </p>
        )}
        {!!requirements.data?.length && (
          <Table heads={['Requirement', 'Counts towards', 'Expires']}>
            {requirements.data.map((q) => (
              <tr key={q.id} className="border-b">
                <td className="max-w-72 py-2 pr-6 break-words">{q.name}</td>
                <td className="max-w-72 py-2 pr-6 break-words">{q.registrationIds.map(nameOf).join(', ')}</td>
                <Expires item={q} />
                <Actions>
                  {website(q)}
                  <Action name="Edit" of={q.name} onClick={() => setOpen({ kind: 'edit requirement', requirement: q })} />
                  <Action name="Delete" of={q.name} onClick={() => setOpen({ kind: 'delete requirement', requirement: q })} />
                </Actions>
              </tr>
            ))}
          </Table>
        )}
      </section>

      {open?.kind === 'add' && <RegistrationDialog onClose={close} />}
      {open?.kind === 'edit' && <RegistrationDialog registration={open.registration} onClose={close} />}
      {open?.kind === 'renew' && <RegistrationDialog registration={open.registration} renew onClose={close} />}
      {open?.kind === 'delete' && (
        <Delete name={open.registration.name} remove={() => deleteRegistration(db, open.registration.id)} onClose={close} />
      )}
      {open?.kind === 'add requirement' && <RequirementDialog onClose={close} />}
      {open?.kind === 'edit requirement' && <RequirementDialog requirement={open.requirement} onClose={close} />}
      {open?.kind === 'delete requirement' && (
        <Delete name={open.requirement.name} remove={() => deleteRequirement(db, open.requirement.id)} onClose={close} />
      )}
    </Page>
  )
}

function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="text-sm text-muted-foreground">
          <tr className="border-b">
            {heads.map((h) => (
              <th key={h} className="py-2 pr-6 font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
            <th className="sticky right-0 bg-background py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function Expires({
  item,
  quiet = false,
}: {
  item: { expires_on: string | null; renew_from?: string | null; matchesAfter: number }
  quiet?: boolean
}) {
  const due = quiet ? null : dueIn(item, today())
  return (
    <td className="py-2 pr-6">
      <div className="flex flex-wrap gap-x-3">
        <span className="tabular-nums">{item.expires_on ? formatDate(item.expires_on) : 'No date yet'}</span>
        {due && <DueWords due={due} />}
      </div>
      {!quiet && item.matchesAfter > 0 && (
        <p className="text-sm text-caution">{count(item.matchesAfter, 'scheduled match', 'scheduled matches')} after this</p>
      )}
    </td>
  )
}

const Actions = ({ children }: { children: ReactNode }) => (
  <td className="sticky right-0 bg-background py-1.5 pl-3 text-right whitespace-nowrap">{children}</td>
)

function Action(props: { name: string; of: string; label?: string; disabled?: boolean; onClick: () => void }) {
  const { name, of, label = `${name} ${of}`, disabled, onClick } = props
  return (
    <Button size="sm" variant="ghost" aria-label={label} disabled={disabled} onClick={onClick}>
      {name}
    </Button>
  )
}

function Delete({ name, remove, onClose }: { name: string; remove: () => Promise<void>; onClose: () => void }) {
  const write = useWrite(remove)
  return (
    <DeleteOrArchive
      name={name}
      usedBy={0}
      users={['record', 'records']}
      archived={false}
      busy={write.isPending}
      error={write.error}
      onDelete={() => write.mutate(undefined, { onSuccess: onClose })}
      onArchive={() => {}}
      onClose={onClose}
    />
  )
}
