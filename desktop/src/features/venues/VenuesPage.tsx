import { useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { DeleteOrArchive } from '@/components/form/DeleteOrArchive'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Switch } from '@/components/ui/switch'
import { deleteVenue, setVenueArchived } from '@/db/venues'
import type { Venue } from '@/domain/venues'
import { cn } from '@/lib/utils'
import { useVenues } from './useVenues'
import { VenueDialog } from './VenueDialog'

type Open = { kind: 'add' } | { kind: 'edit' | 'delete'; venue: Venue } | null

export function VenuesPage() {
  const db = useDb()
  const [showArchived, setShowArchived] = useState(false)
  const [open, setOpen] = useState<Open>(null)
  const venues = useVenues(showArchived)
  const archive = useWrite(({ id, archived }: { id: number; archived: boolean }) => setVenueArchived(db, id, archived))
  const close = () => setOpen(null)

  return (
    <section>
      <header className="mb-4 flex items-center gap-6">
        <h2 className="mr-auto text-lg font-semibold">Venues</h2>
        <label className="flex items-center gap-2 text-muted-foreground">
          <Switch checked={showArchived} onCheckedChange={setShowArchived} />
          Show archived
        </label>
        <Button onClick={() => setOpen({ kind: 'add' })}>Add venue</Button>
      </header>
      {venues.error && <ErrorNote what="This list could not be read." error={venues.error} />}
      {archive.error && <ErrorNote what="This could not be changed." error={archive.error} />}
      {venues.data?.length === 0 && (
        <p className="text-muted-foreground">Nothing here yet. Add a venue now, or while entering a match.</p>
      )}
      {!!venues.data?.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-sm text-muted-foreground">
              <tr className="border-b">
                {['Name', 'Fields', 'Address', 'Round trip'].map((h) => (
                  <th key={h} className="py-2 pr-6 font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
                <th className="sticky right-0 bg-background py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {venues.data.map((v) => (
                <tr key={v.id} className={cn('border-b', v.archived && 'text-muted-foreground')}>
                  <td className="max-w-72 py-2 pr-6 break-words">{v.name}</td>
                  <td className="max-w-72 py-2 pr-6 break-words">{v.fields.map((f) => f.name).join(', ')}</td>
                  <td className="max-w-72 py-2 pr-6 break-words">
                    {v.address}
                    {v.lat === null && <p className="text-sm text-muted-foreground">No location yet</p>}
                  </td>
                  <td className="py-2 pr-6 whitespace-nowrap tabular-nums">
                    {v.round_trip_miles !== null && `${v.round_trip_miles} mi`}
                  </td>
                  <td className="sticky right-0 bg-background py-1.5 pl-3 text-right whitespace-nowrap">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Edit ${v.name}`}
                      onClick={() => setOpen({ kind: 'edit', venue: v })}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${v.archived ? 'Restore' : 'Archive'} ${v.name}`}
                      disabled={archive.isPending}
                      onClick={() => archive.mutate({ id: v.id, archived: !v.archived })}
                    >
                      {v.archived ? 'Restore' : 'Archive'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${v.name}`}
                      onClick={() => setOpen({ kind: 'delete', venue: v })}
                    >
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open?.kind === 'add' && <VenueDialog onClose={close} />}
      {open?.kind === 'edit' && <VenueDialog venue={open.venue} onClose={close} />}
      {open?.kind === 'delete' && <DeleteVenue venue={open.venue} onClose={close} />}
    </section>
  )
}

function DeleteVenue({ venue, onClose }: { venue: Venue; onClose: () => void }) {
  const db = useDb()
  const remove = useWrite((id: number) => deleteVenue(db, id))
  const archive = useWrite((id: number) => setVenueArchived(db, id, true))
  return (
    <DeleteOrArchive
      name={venue.name}
      usedBy={remove.data?.usedBy ?? 0}
      users={['match', 'matches']}
      archived={!!venue.archived}
      busy={remove.isPending || archive.isPending}
      error={remove.error ?? archive.error}
      onDelete={() => remove.mutate(venue.id, { onSuccess: (r) => r.deleted && onClose() })}
      onArchive={() => archive.mutate(venue.id, { onSuccess: onClose })}
      onClose={onClose}
    />
  )
}
