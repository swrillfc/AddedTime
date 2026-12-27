import { type SubmitEvent, useRef, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { type A11y, Field, useFocusOnError } from '@/components/form/Field'
import { options } from '@/components/form/options'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input, Select } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { saveEvent } from '@/db/events'
import type { Checked } from '@/domain/checked'
import {
  CARDS,
  EVENT_TYPES,
  type EventDraft,
  type EventType,
  type EventValues,
  emptyEvent,
  firstCaution,
  GOAL_KINDS,
  guessPeriod,
  type MatchEvent,
  minuteLabel,
  PERIODS,
  PERSON_KINDS,
  personLabel,
  toDraft,
  validateEvent,
} from '@/domain/matches/events'
import { useTaxonomy } from '@/features/settings/useTaxonomy'

export type Teams = { home: string; away: string }

export function EventDialog({
  matchId,
  teams,
  halfMinutes,
  events,
  type,
  event,
  onClose,
}: {
  matchId: number
  teams: Teams
  halfMinutes: number
  events: MatchEvent[]
  type: EventType
  event?: MatchEvent
  onClose: () => void
}) {
  const db = useDb()
  const { data: codes = [] } = useTaxonomy('misconduct_codes', true).rows
  const [draft, setDraft] = useState(() => (event ? toDraft(event) : emptyEvent(type)))
  const [dirty, setDirty] = useState(false)
  const [checked, setChecked] = useState<Checked<EventValues>>()
  const [second, setSecond] = useState<MatchEvent | null>(null)
  const [sendOffNarrative, setSendOffNarrative] = useState('')
  /** Until the user picks a period, it follows the minute. */
  const periodChosen = useRef(!!event && event.period !== guessPeriod(minuteLabel(event), halfMinutes))
  const form = useFocusOnError(checked)
  const save = useWrite((also?: Parameters<typeof saveEvent>[4]) => saveEvent(db, matchId, draft, event?.id, also))
  const errors = checked && !checked.ok ? checked.errors : {}

  const set = (part: Partial<EventDraft>) => {
    setDirty(true)
    setDraft((d) => ({ ...d, ...part }))
  }

  const write = async (also?: Parameters<typeof saveEvent>[4]) => {
    if (save.isPending) return
    const result = await save.mutateAsync(also).catch(() => null) // shown below
    if (result?.ok) onClose()
    else if (result) {
      setSecond(null)
      setChecked(result)
    }
  }

  const submit = (e: SubmitEvent) => {
    e.preventDefault()
    const result = validateEvent(draft, codes)
    setChecked(result)
    if (!result.ok) return
    const others = events.filter((x) => x.id !== event?.id)
    const first = firstCaution(others, result.values)
    // An edit asks only when it is what makes this a second caution.
    if (first && !(event && firstCaution(others, event))) setSecond(first)
    else write()
  }

  if (second && checked?.ok) {
    const { side, person_number, person_name } = checked.values
    return (
      <Dialog
        title={`Second caution for ${side && teams[side]} ${personLabel(person_number, person_name)}`}
        onClose={() => setSecond(null)}
        dirty
      >
        <p>Also record the red card?</p>
        <Field label="What happened (for the send-off report)" className="mt-4">
          {(a11y) => (
            <Textarea {...a11y} rows={5} value={sendOffNarrative} onChange={(e) => setSendOffNarrative(e.target.value)} />
          )}
        </Field>
        {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" className="mr-auto" onClick={() => setSecond(null)}>
            Back
          </Button>
          <Button variant="outline" disabled={save.isPending} onClick={() => write()}>
            Only the yellow
          </Button>
          <Button disabled={save.isPending} onClick={() => write({ secondCautionOf: second.id, sendOffNarrative })}>
            Record both cards
          </Button>
        </div>
      </Dialog>
    )
  }

  type Key = Exclude<keyof EventDraft, 'type'>
  const input = (label: string, key: Key, props: React.ComponentProps<'input'> = {}) => (
    <Field label={label} error={errors[key]}>
      {(a11y) => (
        <Input
          {...a11y}
          autoComplete="off"
          value={draft[key]}
          onChange={(e) => set({ [key]: e.target.value })}
          {...props}
        />
      )}
    </Field>
  )
  const select = (label: string, key: Key, list: React.ReactNode, none = 'Choose', part?: (v: string) => Partial<EventDraft>) => (
    <Field label={label} error={errors[key]}>
      {(a11y: A11y) => (
        <Select {...a11y} value={draft[key]} onChange={(e) => set(part?.(e.target.value) ?? { [key]: e.target.value })}>
          {none && <option value="">{none}</option>}
          {list}
        </Select>
      )}
    </Field>
  )

  const isCard = type === 'card'
  const teamOptional = type === 'injury' || type === 'incident'

  return (
    <Dialog title={`${event ? 'Edit' : 'Add'} ${EVENT_TYPES[type].toLowerCase()}`} onClose={onClose} dirty={dirty}>
      <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid grid-cols-[1fr_2fr] gap-4">
          {input('Minute', 'minute', {
            placeholder: '45+2',
            onChange: (e) =>
              set({
                minute: e.target.value,
                ...(!periodChosen.current && { period: guessPeriod(e.target.value, halfMinutes) }),
              }),
          })}
          {select('When', 'period', options(PERIODS), 'Choose', (period) => {
            periodChosen.current = true
            return { period }
          })}
        </div>
        {select('Team', 'side', options(teams), teamOptional ? 'Neither' : 'Choose')}
        <div className="grid grid-cols-[1fr_2fr] gap-4">
          {input(type === 'substitution' ? 'Number coming on' : 'Number', 'personNumber')}
          {input(type === 'substitution' ? 'Name coming on' : 'Name', 'personName')}
          {type === 'substitution' && input('Number going off', 'offNumber')}
          {type === 'substitution' && input('Name going off', 'offName')}
        </div>
        {type !== 'goal' && type !== 'substitution' && select('Who', 'personKind', options(PERSON_KINDS), '')}
        {type === 'goal' && select('Type of goal', 'goalKind', options(GOAL_KINDS), 'Not noted')}
        {isCard && select('Card', 'card', options(CARDS), 'Choose', (card) => ({ card: card as EventDraft['card'], codeId: '' }))}
        {isCard &&
          select(
            'Reason',
            'codeId',
            codes
              .filter((c) => c.card === draft.card && (!c.archived || String(c.id) === draft.codeId))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}: {c.label}
                  {c.archived ? ' (archived)' : ''}
                </option>
              )),
            draft.card ? 'Choose' : 'Choose a card first',
          )}
        {type !== 'goal' && type !== 'substitution' && (
          <Field label={isCard ? 'What happened (shown in the report)' : 'What happened'} error={errors.narrative}>
            {(a11y) => (
              <Textarea {...a11y} rows={4} value={draft.narrative} onChange={(e) => set({ narrative: e.target.value })} />
            )}
          </Field>
        )}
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
