import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type ReactNode, useId, useState } from 'react'
import { Link } from 'react-router'
import { useDb } from '@/app/DbGate'
import { FilterBar, NothingFits, useMatchYears } from '@/app/FilterBar'
import { useFilter } from '@/app/filterStore'
import { Page } from '@/app/Shell'
import { Bars } from '@/components/Bars'
import { Cell, Table } from '@/components/Table'
import { ErrorNote } from '@/components/ui/error-note'
import { Select } from '@/components/ui/input'
import { insightData, teamsAhead } from '@/db/insights'
import {
  cardTiming,
  compare,
  type Grouping,
  GROUPINGS,
  type InsightCard,
  type InsightMatch,
  monthly,
  PARTS,
  reasons,
  standOut,
} from '@/domain/insights'
import { today } from '@/domain/registrations'
import { formatDate } from '@/domain/time'
import { FirstMatch } from '@/features/matches/MatchListPage'
import { count, formatCents } from '@/lib/format'
import { Ask } from './Ask'

export function InsightsPage() {
  const db = useDb()
  const filter = useFilter((s) => s.filter)
  const years = useMatchYears()
  const { data, error } = useQuery({
    queryKey: ['insights', filter],
    queryFn: () => insightData(db, filter),
    placeholderData: keepPreviousData, // no blink while typing a search
  })
  const empty = years.data?.length === 0
  return (
    <Page title="Insights">
      {error && <ErrorNote what="Your matches could not be read." error={error} />}
      {empty && <FirstMatch />}
      {years.data && !empty && <FilterBar shown={data?.matches.length} />}
      {!empty && data?.matches.length === 0 && <NothingFits />}
      {!!data?.matches.length && <Findings {...data} byDate={!filter.from && !filter.to} />}
      {!empty && <TeamsAhead />}
    </Page>
  )
}

function Findings({ matches, cards, byDate }: { matches: InsightMatch[]; cards: InsightCard[]; byDate: boolean }) {
  const found = standOut(matches, cards, { today: today(), byDate })
  const timing = cardTiming(cards)
  const timed = timing.reduce((sum, n) => sum + n, 0)
  return (
    <>
      <Ask matches={matches} cards={cards} />
      <Part title="What stands out">
        {found.length ? (
          <ul className="max-w-3xl">
            {found.map(({ text, basis }) => (
              <li key={text} className="border-t py-2.5 first:border-t-0">
                <p>{text}</p>
                <p className="text-sm text-muted-foreground">{basis}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="max-w-prose text-muted-foreground">
            Nothing yet. A difference is listed once there are at least 10 matches on each side and it is too large to
            be down to chance.
          </p>
        )}
      </Part>
      <Compare matches={matches} />
      <div className="grid grid-cols-1 gap-x-12 lg:grid-cols-2">
        <Part title="Matches by month">
          <Bars tallies={monthly(matches)} all />
        </Part>
        {cards.length > 0 && (
          <div>
            <Part title="Why cards were shown">
              <Bars tallies={reasons(cards)} />
            </Part>
            {timed > 0 && (
              <Part title="When cards were shown">
                <Bars tallies={PARTS.map((name, i) => ({ name, n: timing[i] }))} all />
                <p className="mt-2 text-sm text-muted-foreground">
                  {timed < cards.length &&
                    `${count(cards.length - timed, 'card')} without a minute in either half not included. `}
                  Time added on counts in the last third.
                </p>
              </Part>
            )}
          </div>
        )}
      </div>
    </>
  )
}

function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mb-12 min-w-0">
      <header className="mb-3 flex items-center gap-4">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function Compare({ matches }: { matches: InsightMatch[] }) {
  const [by, setBy] = useState<Grouping>('league')
  const rows = compare(matches, by)
  const pay = rows.some((r) => r.payCents !== null)
  const drive = rows.some((r) => r.afterDriveCents !== null)
  const paid = rows.some((r) => r.paidAfter !== null)
  const heads = [
    'Matches',
    'Yellows',
    'Reds',
    'Goals',
    ...(pay ? ['Pay'] : []),
    ...(drive ? ['After driving'] : []),
    ...(paid ? ['Days to be paid'] : []),
  ]
  const average = (n: number | null, digits = 1) => n?.toFixed(digits)
  return (
    <Part
      title="Compare your matches"
      action={
        <Select aria-label="Compare by" className="w-40" value={by} onChange={(e) => setBy(e.target.value as Grouping)}>
          {Object.entries(GROUPINGS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      }
    >
      <Table heads={[GROUPINGS[by], ...heads]} right={heads} actions={false}>
        {rows.map((r) => (
          <tr key={r.name} className="border-b">
            <Cell>{r.name ?? <span className="text-muted-foreground">Not recorded</span>}</Cell>
            <Cell right>{r.matches.toLocaleString('en-US')}</Cell>
            <Cell right>{average(r.yellows)}</Cell>
            <Cell right>{average(r.reds, 2)}</Cell>
            <Cell right>{average(r.goals)}</Cell>
            {pay && <Cell right>{r.payCents !== null && formatCents(r.payCents)}</Cell>}
            {drive && <Cell right>{r.afterDriveCents !== null && formatCents(r.afterDriveCents)}</Cell>}
            {paid && <Cell right>{average(r.paidAfter, 0)}</Cell>}
          </tr>
        ))}
      </Table>
      <p className="mt-2 max-w-prose text-sm text-muted-foreground">
        Averages for one match. A difference is not a cause: an older age group may simply play at one venue. A match
        with no cards entered counts as none.
        {drive && ' After driving takes off its share of the drive at the IRS rate.'}
      </p>
    </Part>
  )
}

function TeamsAhead() {
  const db = useDb()
  const { data = [], error } = useQuery({
    queryKey: ['insights', 'teams'],
    queryFn: () => teamsAhead(db, Date.now(), today()),
  })
  if (error) return <ErrorNote what="Your next matches could not be read." error={error} />
  if (!data.length) return null
  return (
    <Part title="Teams you will see again">
      <Table
        heads={['Next match', 'Date', 'Team', 'Matches', 'Last seen', 'Yellows', 'Reds']}
        right={['Matches', 'Yellows', 'Reds']}
        actions={false}
      >
        {data.map((t) => (
          <tr key={`${t.matchId} ${t.team}`} className="border-b">
            <Cell>
              <Link to={`/matches/${t.matchId}`} className="hover:underline">
                {t.home} vs. {t.away}
              </Link>
            </Cell>
            <Cell className="tabular-nums">{formatDate(t.date)}</Cell>
            <Cell>{t.team}</Cell>
            <Cell right>{t.seen}</Cell>
            <Cell className="tabular-nums">{formatDate(t.last)}</Cell>
            <Cell right>{t.yellows}</Cell>
            <Cell right>{t.reds}</Cell>
          </tr>
        ))}
      </Table>
      <p className="mt-2 max-w-prose text-sm text-muted-foreground">
        From your next five matches, whatever the filters above. The cards are those shown to that team, in total.
      </p>
    </Part>
  )
}
