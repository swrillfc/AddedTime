import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, type RefObject, type SubmitEvent, useRef, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { type A11y, Field } from '@/components/form/Field'
import { RefOptions } from '@/components/form/RefOptions'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'
import { listVenues } from '@/db/venues'
import { type MatchDraft, type ScoreKey, usualCrew } from '@/domain/matches/match'
import { type MatchStatus, STATUSES, SURFACES } from '@/domain/matches/values'
import { sameName } from '@/domain/checked'
import { useTaxonomy } from '@/features/settings/useTaxonomy'
import { useVenues } from '@/features/venues/useVenues'
import { VenueDialog } from '@/features/venues/VenueDialog'
import { CrewEditor } from './CrewEditor'

const ZONES: Record<string, string> = {
  'America/New_York': 'Eastern',
  'America/Chicago': 'Central',
  'America/Denver': 'Mountain',
  'America/Phoenix': 'Arizona',
  'America/Los_Angeles': 'Pacific',
  'America/Anchorage': 'Alaska',
  'Pacific/Honolulu': 'Hawaii',
}
const SCORES: [ScoreKey, string][] = [
  ['ht', 'Half time'],
  ['ft', 'Full time'],
  ['et', 'Extra time'],
  ['pk', 'Penalties'],
]
type TextKey = { [K in keyof MatchDraft]: MatchDraft[K] extends string ? K : never }[keyof MatchDraft]

/** The whole form for one match. The page around it owns saving. */
export function MatchForm({
  form,
  draft,
  errors,
  onChange,
  onSubmit,
  startFocused = false,
  children,
}: {
  form: RefObject<HTMLFormElement | null>
  draft: MatchDraft
  errors: Record<string, string>
  onChange: (update: (draft: MatchDraft) => MatchDraft) => void
  onSubmit: (e: SubmitEvent) => void
  startFocused?: boolean
  /** The buttons. */
  children: ReactNode
}) {
  const db = useDb()
  const client = useQueryClient()
  const { data: leagues = [] } = useTaxonomy('leagues', true).rows
  const { data: roles = [] } = useTaxonomy('roles', true).rows
  const { data: ageGroups = [] } = useTaxonomy('age_groups', true).rows
  const { data: tags = [] } = useTaxonomy('tags', true).rows
  const { data: venues = [] } = useVenues(true)
  const [addingVenue, setAddingVenue] = useState(false)
  /** What was filled in for the user, which a later choice may replace. */
  const filled = useRef({ assignerId: '', surface: '' })

  const set = (part: Partial<MatchDraft>) => onChange((d) => ({ ...d, ...part }))

  const fill = (key: 'assignerId' | 'surface', value: unknown): Partial<MatchDraft> => {
    if (!value || (draft[key] && draft[key] !== filled.current[key])) return {}
    filled.current[key] = String(value)
    return { [key]: String(value) }
  }
  const chooseLeague = (leagueId: string) =>
    set({ leagueId, ...fill('assignerId', leagues.find((l) => String(l.id) === leagueId)?.default_assigner_id) })
  const chooseField = (fieldId: string, from = venues) =>
    set({ fieldId, ...fill('surface', from.flatMap((v) => v.fields).find((f) => String(f.id) === fieldId)?.surface) })
  const chooseRole = (myRoleId: string) =>
    set({ myRoleId, ...(draft.crew.every((c) => !c.name && !c.email) && { crew: usualCrew(roles, myRoleId) }) })
  const setScore = (key: ScoreKey, side: 'home' | 'away', value: string) =>
    set({
      score: { ...draft.score, [key]: { ...draft.score[key], [side]: value } },
      ...(key === 'ft' && value && draft.status === 'scheduled' && { status: 'completed' as const }),
    })

  const venueAdded = async (name: string) => {
    const all = await listVenues(db)
    client.setQueryData(['venues', true], all)
    const field = all.find((v) => sameName(v.name, name))?.fields[0]
    if (field) chooseField(String(field.id), all)
  }

  const input = (label: string, key: TextKey, props: React.ComponentProps<'input'> & { required?: boolean } = {}) => {
    const { required, ...rest } = props
    return (
      <Field label={label} error={errors[key]} required={required}>
        {(a11y) => (
          <Input
            {...a11y}
            autoComplete="off"
            value={draft[key] as string}
            onChange={(e) => set({ [key]: e.target.value })}
            {...rest}
          />
        )}
      </Field>
    )
  }
  const select = (
    label: string,
    key: TextKey,
    options: ReactNode,
    { choose = (value: string) => set({ [key]: value }), none = 'None', required = false, beside = null as ReactNode } = {},
  ) => (
    <Field label={label} error={errors[key]} required={required}>
      {(a11y: A11y) => (
        <div className="flex gap-2">
          <Select {...a11y} value={draft[key] as string} onChange={(e) => choose(e.target.value)}>
            {none && <option value="">{none}</option>}
            {options}
          </Select>
          {beside}
        </div>
      )}
    </Field>
  )

  const stopped = draft.status === 'abandoned' || draft.status === 'suspended'
  const usualHalf = ageGroups.find((g) => String(g.id) === draft.ageGroupId)?.half_minutes
  const zones = { ...ZONES, ...(!(draft.timeZone in ZONES) && { [draft.timeZone]: draft.timeZone.replaceAll('_', ' ') }) }

  return (
    <>
      <form ref={form} onSubmit={onSubmit} noValidate className="flex max-w-4xl flex-col gap-8">
        <Section title="Assignment">
          <div className="grid grid-cols-4 gap-4">
            {input('Date', 'date', { type: 'date', required: true, autoFocus: startFocused })}
            {input('Kickoff', 'time', { type: 'time' })}
            {select('Time zone', 'timeZone', entries(zones), { none: '' })}
            {select('Status', 'status', entries(STATUSES), {
              none: '',
              choose: (status) => set({ status: status as MatchStatus }),
            })}
          </div>
          <div className="grid grid-cols-2 gap-4">
            {input('Home team', 'home', { required: true })}
            {input('Away team', 'away', { required: true })}
            {select('League', 'leagueId', <RefOptions to="leagues" current={draft.leagueId} />, { choose: chooseLeague })}
            {select('Assigner', 'assignerId', <RefOptions to="assigners" current={draft.assignerId} />)}
          </div>
          <div className="grid grid-cols-3 gap-4">
            {select('Your role', 'myRoleId', <RefOptions to="roles" current={draft.myRoleId} />, {
              choose: chooseRole,
              none: 'Choose',
              required: true,
            })}
            {select('Age group', 'ageGroupId', <RefOptions to="age_groups" current={draft.ageGroupId} />)}
            {input('Game number', 'externalRef')}
          </div>
          <div className="grid grid-cols-[2fr_1fr] gap-4">
            {select(
              'Field',
              'fieldId',
              venues.flatMap((v) =>
                v.fields
                  .filter((f) => !v.archived || String(f.id) === draft.fieldId)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {v.name}, {f.name}
                    </option>
                  )),
              ),
              {
                choose: chooseField,
                beside: (
                  <Button variant="outline" onClick={() => setAddingVenue(true)}>
                    Add venue
                  </Button>
                ),
              },
            )}
            {select('Surface', 'surface', entries(SURFACES))}
          </div>
        </Section>

        <Section title="Crew">
          <CrewEditor crew={draft.crew} errors={errors} onChange={(crew) => set({ crew })} />
        </Section>

        <Section title="Result">
          <div className="grid grid-cols-4 gap-4">
            {SCORES.map(([key, label]) => (
              <ScoreInput
                key={key}
                label={label}
                value={draft.score[key]}
                error={errors[`score.${key}`]}
                onChange={(side, value) => setScore(key, side, value)}
              />
            ))}
          </div>
          {stopped && (
            <div className="grid grid-cols-[2fr_1fr] gap-4">
              {input('Why it stopped', 'stoppageReason', { required: true })}
              {input('Minute it stopped', 'stoppedMinute', { inputMode: 'numeric' })}
            </div>
          )}
        </Section>

        <Section title="Conditions and notes">
          <div className="grid grid-cols-4 gap-4">
            {input('Weather', 'weather')}
            {input('Temperature (°F)', 'temperatureF', { inputMode: 'decimal' })}
            {input('Field conditions', 'fieldConditions')}
            {input('Half length (minutes)', 'halfMinutes', {
              inputMode: 'numeric',
              placeholder: usualHalf ? String(usualHalf) : undefined,
            })}
          </div>
          <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
            <legend className="mb-1.5">Tags</legend>
            {tags
              .filter((t) => !t.archived || draft.tagIds.includes(t.id))
              .map((t) => (
                <label key={t.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={draft.tagIds.includes(t.id)}
                    onChange={(e) =>
                      set({
                        tagIds: e.target.checked
                          ? [...draft.tagIds, t.id].sort((a, b) => a - b)
                          : draft.tagIds.filter((id) => id !== t.id),
                      })
                    }
                  />
                  {t.name}
                </label>
              ))}
          </fieldset>
          <Field label="Notes">
            {(a11y) => (
              <textarea
                {...a11y}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2"
                value={draft.notes}
                onChange={(e) => set({ notes: e.target.value })}
              />
            )}
          </Field>
          <p className="-mt-2 text-sm text-muted-foreground">Notes are for you and never appear in the report.</p>
        </Section>
        {children}
      </form>
      {addingVenue && <VenueDialog onSaved={venueAdded} onClose={() => setAddingVenue(false)} />}
    </>
  )
}

const entries = (list: Record<string, string>) =>
  Object.entries(list).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ))

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function ScoreInput({
  label,
  value,
  error,
  onChange,
}: {
  label: string
  value: { home: string; away: string }
  error?: string
  onChange: (side: 'home' | 'away', value: string) => void
}) {
  const box = (side: 'home' | 'away') => (
    <Input
      aria-label={`${label}, ${side}`}
      aria-invalid={error ? true : undefined}
      placeholder={side === 'home' ? 'Home' : 'Away'}
      inputMode="numeric"
      autoComplete="off"
      className="text-center tabular-nums"
      value={value[side]}
      onChange={(e) => onChange(side, e.target.value)}
    />
  )
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5">{label}</legend>
      <div className="flex items-center gap-2">
        {box('home')}
        <span aria-hidden>:</span>
        {box('away')}
      </div>
      {error && <p className="mt-1.5 text-sm text-caution">{error}</p>}
    </fieldset>
  )
}
