import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { CardMark } from '@/components/CardMark'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { deleteEvent, listEvents } from '@/db/events'
import {
  EVENT_TYPES,
  type EventType,
  GOAL_KINDS,
  type MatchEvent,
  minuteLabel,
  PERIODS,
  personLabel,
} from '@/domain/matches/events'
import type { MatchDraft } from '@/domain/matches/match'
import { useTaxonomy } from '@/features/settings/useTaxonomy'
import { EventDialog } from './EventDialog'

const describe = (e: MatchEvent) =>
  e.type === 'card'
    ? e.code
      ? `${e.code}: ${e.codeLabel}`
      : 'No reason recorded'
    : e.type === 'goal'
      ? e.goal_kind && GOAL_KINDS[e.goal_kind]
      : e.type === 'substitution'
        ? `For ${personLabel(e.off_number, e.off_name)}`
        : e.narrative

export function EventsPanel({ id, match }: { id: number; match: MatchDraft }) {
  const db = useDb()
  const events = useQuery({ queryKey: ['match', id, 'events'], queryFn: () => listEvents(db, id) })
  const { data: ageGroups = [] } = useTaxonomy('age_groups', true).rows
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState<EventType | null>(null)
  const [deleting, setDeleting] = useState<MatchEvent | null>(null)
  // In the address, so the report page can link straight to the event to fix.
  const editing = events.data?.find((e) => String(e.id) === params.get('event'))
  const usual = ageGroups.find((g) => String(g.id) === match.ageGroupId)?.half_minutes
  const halfMinutes = Number(match.halfMinutes || usual || 45)

  if (events.error) return <ErrorNote what="These events could not be read." error={events.error} />
  if (!events.data) return null
  return (
    <section>
      <div className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(EVENT_TYPES) as EventType[]).map((type) => (
          <Button key={type} variant={type === 'card' ? 'default' : 'outline'} onClick={() => setAdding(type)}>
            Add {EVENT_TYPES[type].toLowerCase()}
          </Button>
        ))}
      </div>
      {events.data.length === 0 ? (
        <p className="text-muted-foreground">No events yet. Cards, goals and anything else for the report go here.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-sm text-muted-foreground">
              <tr className="border-b">
                {['Minute', 'Event', 'Team', 'Person', 'Details'].map((h) => (
                  <th key={h} className="py-2 pr-6 font-medium">
                    {h}
                  </th>
                ))}
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {events.data.map((e) => {
                const person = personLabel(e.person_number, e.person_name)
                const name = [EVENT_TYPES[e.type].toLowerCase(), minuteLabel(e), person].filter(Boolean).join(' ')
                return (
                  <tr key={e.id} className="border-b">
                    <td className="py-2 pr-6 whitespace-nowrap tabular-nums">{minuteLabel(e) || PERIODS[e.period]}</td>
                    <td className="py-2 pr-6 whitespace-nowrap">
                      {e.card ? (
                        <span className="inline-flex items-center gap-2">
                          <CardMark card={e.card} /> Card
                        </span>
                      ) : (
                        EVENT_TYPES[e.type]
                      )}
                    </td>
                    <td className="py-2 pr-6">{e.side && match[e.side]}</td>
                    <td className="py-2 pr-6">{person}</td>
                    <td className="max-w-md py-2 pr-6 break-words">
                      {describe(e)}
                      {e.card === 'red' && !e.narrative && (
                        <span className="block text-sm text-caution">Needs a write-up</span>
                      )}
                    </td>
                    <td className="py-1.5 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${name}`}
                        onClick={() => setParams({ event: String(e.id) }, { replace: true })}
                      >
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={`Delete ${name}`} onClick={() => setDeleting(e)}>
                        Delete
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {(adding || editing) && (
        <EventDialog
          matchId={id}
          teams={{ home: match.home, away: match.away }}
          halfMinutes={halfMinutes}
          events={events.data}
          type={editing?.type ?? adding!}
          event={editing}
          onClose={() => {
            setAdding(null)
            if (params.has('event')) setParams({}, { replace: true })
          }}
        />
      )}
      {deleting && <DeleteEvent event={deleting} onClose={() => setDeleting(null)} />}
    </section>
  )
}

function DeleteEvent({ event, onClose }: { event: MatchEvent; onClose: () => void }) {
  const db = useDb()
  const remove = useWrite(() => deleteEvent(db, event.id))
  return (
    <Dialog title={`Delete this ${EVENT_TYPES[event.type].toLowerCase()}?`} onClose={onClose}>
      <p className="text-muted-foreground">This cannot be undone.</p>
      {remove.error && <ErrorNote what="This could not be deleted." error={remove.error} />}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          disabled={remove.isPending}
          onClick={() => remove.mutate(undefined, { onSuccess: onClose })}
        >
          Delete
        </Button>
      </div>
    </Dialog>
  )
}
