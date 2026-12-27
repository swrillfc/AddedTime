import { type ReactNode, useId } from 'react'
import { Link } from 'react-router'
import { FilterBar, NothingFits, useMatchYears } from '@/app/FilterBar'
import { useFilter } from '@/app/filterStore'
import { Page } from '@/app/Shell'
import { CardMark } from '@/components/CardMark'
import { ErrorNote } from '@/components/ui/error-note'
import { earned } from '@/db/finances'
import type { MatchListItem } from '@/db/matches'
import { type Summary, summarise, type Tally } from '@/domain/dashboard'
import { isFiltering, matchWhere } from '@/domain/filters'
import { formatDate, formatTime } from '@/domain/time'
import { brief, type Weather } from '@/domain/weather'
import { AddMatch, FirstMatch } from '@/features/matches/MatchListPage'
import { useMatches } from '@/features/matches/useMatches'
import { Renewals } from '@/features/registrations/Renewals'
import { useForecasts } from '@/features/weather/useWeather'
import { useMoney } from '@/features/finances/useFinances'
import { count, formatCents } from '@/lib/format'

export function DashboardPage() {
  const matches = useMatches()
  const years = useMatchYears()
  const error = matches.error ?? years.error
  const empty = years.data?.length === 0
  return (
    <Page title="Dashboard" action={<AddMatch />}>
      <Renewals />
      {error && <ErrorNote what="Your matches could not be read." error={error} />}
      {empty && <FirstMatch />}
      {years.data && !empty && <FilterBar shown={matches.data?.length} />}
      {!empty && matches.data?.length === 0 && <NothingFits />}
      {!!matches.data?.length && <Overview summary={summarise(matches.data, Date.now())} />}
    </Page>
  )
}

function Overview({ summary }: { summary: Summary }) {
  const { data: forecasts } = useForecasts()
  const filtering = useFilter((s) => isFiltering(s.filter))
  const { upcoming, needsResult, toReport, worked, byRole, byLeague, yellows, reds } = summary
  return (
    <div className="grid grid-cols-1 gap-x-12 gap-y-10 lg:grid-cols-2">
      <Part title="Next assignments">
        {upcoming.length ? <Matches matches={upcoming} forecasts={forecasts} /> : (
          <Nothing>{filtering ? 'Nothing scheduled that fits these filters.' : 'Nothing scheduled.'}</Nothing>
        )}
      </Part>
      {needsResult.length > 0 && (
        <Part title="Needs a result">
          <Matches matches={needsResult} />
        </Part>
      )}
      <Part title="Reports to finish">
        {toReport.length ? (
          <Matches matches={toReport} to="/report" />
        ) : (
          <Nothing>
            {filtering ? 'No unfinished reports that fit these filters.' : 'Every match you worked has a final report.'}
          </Nothing>
        )}
      </Part>
      {worked > 0 && (
        <>
          <div className="border-t pt-8 lg:col-span-2">
            <div className="flex flex-wrap items-baseline gap-x-12 gap-y-3">
              <h2 className="text-2xl font-semibold">{count(worked, 'match', 'matches')} worked</h2>
              <CardRate card="yellow" total={yellows} worked={worked} />
              <CardRate card="red" total={reds} worked={worked} />
              <Earned />
            </div>
          </div>
          <Part title="By role">
            <Bars tallies={byRole} />
          </Part>
          <Part title="By league">
            <Bars tallies={byLeague} />
          </Part>
        </>
      )}
    </div>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h2 id={id} className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

const Nothing = ({ children }: { children: string }) => <p className="text-muted-foreground">{children}</p>

function Matches({
  matches,
  to = '',
  forecasts,
}: {
  matches: MatchListItem[]
  to?: string
  forecasts?: Map<number, Weather>
}) {
  const more = matches.length - 5
  return (
    <>
      <ul>
        {matches.slice(0, 5).map((m) => (
          <li key={m.id} className="grid grid-cols-[6rem_5rem_1fr_auto] gap-x-3 border-t py-2 first:border-t-0">
            <span className="tabular-nums">{formatDate(m.date)}</span>
            <span className="text-muted-foreground tabular-nums">
              {m.kickoffAt !== null && formatTime(m.kickoffAt, m.timeZone)}
            </span>
            <Link to={`/matches/${m.id}${to}`} className="min-w-0 font-medium break-words hover:underline">
              {m.home} vs. {m.away}
            </Link>
            <span className="text-muted-foreground">{m.role}</span>
            <Forecast weather={forecasts?.get(m.id)} />
          </li>
        ))}
      </ul>
      {more > 0 && <p className="mt-2 text-muted-foreground">And {more.toLocaleString('en-US')} more.</p>}
    </>
  )
}

function Forecast({ weather }: { weather?: Weather }) {
  if (!weather) return null
  return (
    <p className="col-start-3 text-sm text-muted-foreground">
      <span>{brief(weather)}</span>
      {weather.storms && <span className="text-caution"> Thunderstorms possible</span>}
    </p>
  )
}

/** From the fees of the matches on this page. */
function Earned() {
  const filter = useFilter((s) => s.filter)
  const { data } = useMoney(['earned', JSON.stringify(filter)], (db) => earned(db, matchWhere(filter)))
  if (!data || !(data.paid + data.owed)) return null
  return (
    <p className="flex gap-x-4 tabular-nums">
      <span>{formatCents(data.paid)} received</span>
      {data.owed > 0 && <span className="text-muted-foreground">{formatCents(data.owed)} waiting</span>}
    </p>
  )
}

function CardRate({ card, total, worked }: { card: 'yellow' | 'red'; total: number; worked: number }) {
  return (
    <p className="flex items-baseline gap-2">
      <CardMark card={card} />
      <span>{count(total, `${card} card`)}</span>
      {total / worked >= 0.1 && (
        <span className="text-muted-foreground">{(total / worked).toFixed(1)} per match</span>
      )}
    </p>
  )
}

/** Counts as bars. Every bar carries its number, so nothing depends on reading lengths. */
function Bars({ tallies }: { tallies: Tally[] }) {
  const shown = tallies.length > 8 ? tallies.slice(0, 7) : tallies
  const rest = tallies.slice(shown.length)
  const rows = rest.length
    ? [...shown, { name: `${rest.length} others`, n: rest.reduce((sum, t) => sum + t.n, 0) }]
    : shown
  const most = Math.max(...rows.map((t) => t.n))
  return (
    <table className="w-full">
      <tbody>
        {rows.map(({ name, n }) => (
          <tr key={name}>
            <th scope="row" className="w-44 py-1.5 pr-4 text-left font-normal break-words">
              {name}
            </th>
            <td className="py-1.5">
              <div className="flex items-center gap-2">
                <div
                  aria-hidden
                  className="h-3.5 min-w-1 rounded-r bg-input"
                  style={{ width: `calc((100% - 3rem) * ${n / most})` }}
                />
                <span className="tabular-nums">{n.toLocaleString('en-US')}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
