import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type ReactNode, useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useDb } from '@/app/DbGate'
import { FilterBar, useMatchYears } from '@/app/FilterBar'
import { useFilter } from '@/app/filterStore'
import { Page } from '@/app/Shell'
import { Cell, Table } from '@/components/Table'
import { ErrorNote } from '@/components/ui/error-note'
import { Select } from '@/components/ui/input'
import { fieldsInUse, matchTrack, type RecordedMatch, recordedMatches } from '@/db/pitches'
import type { Db } from '@/db/types'
import { isFiltering, type MatchFilter } from '@/domain/filters'
import { addGrids } from '@/domain/telemetry/density'
import { MPH } from '@/domain/telemetry/movement'
import { YARD } from '@/domain/telemetry/pitch'
import { type MatchReading, readMatch } from '@/domain/telemetry/reading'
import { formatDate } from '@/domain/time'
import { miles } from '@/features/finances/DrivesTab'
import { count } from '@/lib/format'
import { MatchColumns } from './charts'
import { Heatmap } from './Heatmap'
import { METRES, mph } from './MatchMovement'
import { MissingPoints } from './MissingPoints'

type Read = RecordedMatch & MatchReading

/** Matches read since the app was opened, by what their figures come from. */
const seen = new WeakMap<Db, Map<string, MatchReading>>()

/** One match at a time, so the window stays usable with years of recordings. */
async function readAll(db: Db, filter: MatchFilter): Promise<Read[]> {
  const known = seen.get(db) ?? new Map<string, MatchReading>()
  seen.set(db, known)
  const read: Read[] = []
  for (const match of await recordedMatches(db, filter)) {
    const key = `${match.id} ${match.version}`
    let reading = known.get(key)
    if (!reading) {
      const track = await matchTrack(db, match.id)
      if (!track) continue
      reading = readMatch(track, match.family === 'assistant')
      known.set(key, reading)
    }
    read.push({ ...match, ...reading })
  }
  return read
}

export function PitchPage() {
  const db = useDb()
  const filter = useFilter((s) => s.filter)
  const years = useMatchYears()
  const { data, error } = useQuery({
    queryKey: ['movement', filter],
    queryFn: () => readAll(db, filter),
    placeholderData: keepPreviousData, // no blink while typing a search
  })
  return (
    <Page title="Pitch Analytics & Heatmaps">
      <MissingPoints />
      {!!years.data?.length && <FilterBar shown={data?.length} />}
      {error && <ErrorNote what="Your recordings could not be read." error={error} />}
      {!data && !error && <p role="status">Reading your recordings.</p>}
      {data?.length === 0 && (
        <p className="mb-10 max-w-prose text-muted-foreground">
          {isFiltering(filter) ? 'No recorded match fits these filters.' : 'No match has a recording yet.'} Add
          recordings from your watch under{' '}
          <Link to="/integrations" className="text-foreground underline">
            Integrations / Import
          </Link>
          .
        </p>
      )}
      {!!data?.length && <Season matches={data} />}
      <Fields />
    </Page>
  )
}

const ROLES: Record<string, string> = {
  center: 'As centre referee',
  assistant: 'As assistant referee',
  fourth: 'As fourth official',
}
const MEASURES = {
  metres: { name: 'Distance (miles)', of: (n: number) => n / METRES, words: (n: number) => miles(n) },
  topSpeed: { name: 'Top speed (mph)', of: (n: number) => n / MPH, words: (n: number) => `${n.toFixed(1)} mph` },
  sprints: { name: 'Sprints', of: (n: number) => n, words: (n: number) => count(n, 'sprint') },
  avgHr: { name: 'Average heart rate', of: (n: number) => n, words: (n: number) => `${Math.round(n)} beats a minute` },
}
type Measure = keyof typeof MEASURES

function Season({ matches }: { matches: Read[] }) {
  const [measure, setMeasure] = useState<Measure>('metres')
  const { name, of, words } = MEASURES[measure]
  const covered = matches.flatMap((m) => m.totals.metres ?? [])
  const total = covered.reduce((a, b) => a + b, 0) / METRES
  return (
    <>
      {covered.length > 0 && (
        <p className="mb-8 text-xl font-semibold">
          {miles(total)} in {count(covered.length, 'match', 'matches')}, {miles(total / covered.length)} on average
        </p>
      )}
      <Positions matches={matches} />
      <Part title="Match by match">
        <Select
          aria-label="Measure"
          className="mb-3 w-52"
          value={measure}
          onChange={(e) => setMeasure(e.target.value as Measure)}
        >
          {Object.entries(MEASURES).map(([key, m]) => (
            <option key={key} value={key}>
              {m.name}
            </option>
          ))}
        </Select>
        <MatchColumns
          title={name}
          format={words}
          items={matches.map((m) => {
            const value = m.totals[measure]
            return {
              key: m.id,
              name: `${formatDate(m.date)}, ${m.home} vs. ${m.away}`,
              value: value === null ? null : of(value),
            }
          })}
        />
        <Table
          heads={['Date', 'Match', 'Distance', 'Top speed', 'Sprints', 'Average HR', 'Highest HR']}
          right={['Distance', 'Top speed', 'Sprints', 'Average HR', 'Highest HR']}
          actions={false}
        >
          {matches.toReversed().map(({ id, date, home, away, totals: t }) => (
            <tr key={id} className="border-b">
              <Cell className="tabular-nums">{formatDate(date)}</Cell>
              <Cell>
                <Link to={`/matches/${id}/movement`} className="hover:underline">
                  {home} vs. {away}
                </Link>
              </Cell>
              <Cell right>{t.metres !== null && miles(t.metres / METRES)}</Cell>
              <Cell right>{t.topSpeed !== null && mph(t.topSpeed)}</Cell>
              <Cell right>{t.sprints}</Cell>
              <Cell right>{t.avgHr !== null && Math.round(t.avgHr)}</Cell>
              <Cell right>{t.maxHr}</Cell>
            </tr>
          ))}
        </Table>
      </Part>
    </>
  )
}

function Positions({ matches }: { matches: Read[] }) {
  const drawn = matches.filter((m) => m.grid)
  const roles = Object.keys(ROLES).filter((r) => drawn.some((m) => m.family === r))
  const [chosen, setChosen] = useState('center')
  const role = roles.includes(chosen) ? chosen : roles[0]
  const shown = useMemo(() => matches.filter((m) => m.grid && m.family === role), [matches, role])
  const grid = useMemo(() => addGrids(shown.map((m) => m.grid!)), [shown])
  if (!role) return null
  return (
    <Part title="Where you were">
      <div className="mb-3 flex items-center gap-4">
        <Select aria-label="Role" className="w-52" value={role} onChange={(e) => setChosen(e.target.value)}>
          {roles.map((r) => (
            <option key={r} value={r}>
              {ROLES[r]}
            </option>
          ))}
        </Select>
        <span className="text-muted-foreground">{count(shown.length, 'match', 'matches')}</span>
      </div>
      <Heatmap
        grid={grid}
        label={`Where you were on the pitch in ${count(shown.length, 'match', 'matches')}. ${ROLES[role]}.`}
      />
      {role === 'assistant' && (
        <p className="mt-2 text-sm text-muted-foreground">
          Every match is turned so that your touchline is at the bottom.
        </p>
      )}
    </Part>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mb-10">
      <h2 id={id} className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Fields() {
  const db = useDb()
  const { data, error } = useQuery({ queryKey: ['fields in use'], queryFn: () => fieldsInUse(db) })
  if (error) return <ErrorNote what="Your fields could not be read." error={error} />
  if (!data?.length) return null
  const yards = (m: number) => Math.round(m / YARD)
  return (
    <Part title="Fields">
      <Table heads={['Field', 'Matches', 'Size']} right={['Matches']} actions={false}>
        {data.map((f) => (
          <tr key={f.id} className="border-b">
            <Cell>
              <Link to={`/pitch/fields/${f.id}`} className="hover:underline">
                {f.venue}, {f.field}
              </Link>
            </Cell>
            <Cell right>{f.matches}</Cell>
            <Cell>
              {f.length === null || f.width === null ? (
                <span className="text-muted-foreground">No GPS reference points</span>
              ) : (
                `${yards(f.length)} by ${yards(f.width)} yards`
              )}
            </Cell>
          </tr>
        ))}
      </Table>
    </Part>
  )
}
