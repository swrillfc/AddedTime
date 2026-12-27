import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Select } from '@/components/ui/input'
import { type MatchTrack, matchTrack, saveHalves } from '@/db/pitches'
import { density, ninths } from '@/domain/telemetry/density'
import { byMinute, type Halves, MPH, spans, summarise, type Totals, ZONES } from '@/domain/telemetry/movement'
import { halvesOf, onPitch } from '@/domain/telemetry/reading'
import { formatTime } from '@/domain/time'
import { miles } from '@/features/finances/DrivesTab'
import { MinuteChart } from './charts'
import { Heatmap, Ninths } from './Heatmap'

export const METRES = 1609.344
const MINUTE = 60_000

export function MatchMovement({ id }: { id: number }) {
  const db = useDb()
  const { data, error } = useQuery({ queryKey: ['match', id, 'track'], queryFn: () => matchTrack(db, id) })
  if (error) return <ErrorNote what="The recording could not be read." error={error} />
  if (data === undefined) return null
  if (data === null)
    return (
      <p className="max-w-prose text-muted-foreground">
        This match has no recording yet. Add one from your watch under{' '}
        <Link to="/integrations" className="text-foreground underline">
          Integrations / Import
        </Link>
        .
      </p>
    )
  return <Movement id={id} track={data} />
}

const WHICH = { both: 'Both halves', first: 'First half', second: 'Second half' }

function Movement({ id, track }: { id: number; track: MatchTrack }) {
  const start = useMemo(() => halvesOf(track), [track])
  const [edited, setEdited] = useState<Halves | null>(null)
  const [which, setWhich] = useState<keyof typeof WHICH>('both')
  const halves = edited ?? start.halves
  const within = useMemo(() => {
    const [first, second] = spans(halves)
    return { both: [first, second], first: [first], second: [second] }[which]
  }, [halves, which])
  const totals = useMemo(() => summarise(track.points, within), [track, within])
  const place = useMemo(() => onPitch(track, within), [track, within])
  const grid = useMemo(() => place && density(place.stays, place.length, place.width), [place])
  const minutes = useMemo(() => byMinute(track.points, 0, track.endedAt - track.startedAt), [track])
  const chart = {
    kickoff: halves[0] / MINUTE,
    play: spans(halves).map(([a, b]) => [a / MINUTE, b / MINUTE] as [number, number]),
  }

  return (
    <div className="flex flex-col gap-10">
      <HalvesForm
        id={id}
        track={track}
        halves={halves}
        from={start.from}
        changed={edited !== null}
        onChange={setEdited}
      />
      <section aria-label="Movement" className="flex flex-col gap-6">
        <Select
          aria-label="Part of the match"
          className="w-44"
          value={which}
          onChange={(e) => setWhich(e.target.value as keyof typeof WHICH)}
        >
          {Object.entries(WHICH).map(([key, words]) => (
            <option key={key} value={key}>
              {words}
            </option>
          ))}
        </Select>
        <Figures totals={totals} />
        {!grid || !place ? (
          <NoHeatmap track={track} />
        ) : place.stays.length ? (
          <div>
            <Heatmap grid={grid} label={`Where you were on the pitch. ${WHICH[which]}.`} />
            <Ninths shares={ninths(place.stays, place.length, place.width)} />
          </div>
        ) : (
          <p className="text-muted-foreground">There are no GPS positions for this part.</p>
        )}
        <Zones totals={totals} />
      </section>
      <section aria-labelledby="minutes" className="flex flex-col gap-6">
        <div>
          <h2 id="minutes" className="text-lg font-semibold">
            Minute by minute
          </h2>
          <p className="text-muted-foreground">Counted from kickoff, half time included. The halves are shaded.</p>
        </div>
        <MinuteChart
          title="Speed"
          unit="mph"
          digits={1}
          fromZero
          values={minutes.map((m) => m.speed && m.speed / MPH)}
          {...chart}
        />
        <MinuteChart title="Heart rate" unit="beats a minute" values={minutes.map((m) => m.hr)} {...chart} />
      </section>
    </div>
  )
}

function NoHeatmap({ track }: { track: MatchTrack }) {
  if (!track.points.some((p) => p.lat !== null))
    return <p className="text-muted-foreground">This recording has no GPS positions, so there is no heatmap.</p>
  if (track.fieldId === null)
    return <p className="text-caution">For a heatmap, choose the venue and field of this match under Details.</p>
  return (
    <p className="text-caution">
      This field needs GPS reference points before there can be a heatmap.{' '}
      <Link to={`/pitch/fields/${track.fieldId}`} className="underline">
        Mark its corners
      </Link>
    </p>
  )
}

export const mph = (speed: number) => `${(speed / MPH).toFixed(1)} mph`

function Figures({ totals: t }: { totals: Totals }) {
  const figures = [
    ['Distance', t.metres !== null && miles(t.metres / METRES)],
    ['Top speed', t.topSpeed !== null && mph(t.topSpeed)],
    ['Sprints', t.sprints !== null && String(t.sprints)],
    ['Average heart rate', t.avgHr !== null && String(Math.round(t.avgHr))],
    ['Highest heart rate', t.maxHr !== null && String(t.maxHr)],
  ].filter(([, value]) => value !== false)
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-4">
      {figures.map(([name, value]) => (
        <div key={String(name)}>
          <dt className="text-sm text-muted-foreground">{name}</dt>
          <dd className="text-xl font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const clock = (seconds: number) =>
  `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`

function Zones({ totals: { zones } }: { totals: Totals }) {
  const most = Math.max(...zones)
  if (!most) return null
  return (
    <table className="w-full max-w-3xl">
      <caption className="mb-1 text-left font-medium">Time at each speed</caption>
      <tbody>
        {ZONES.map((zone, i) => (
          <tr key={zone.name}>
            <th scope="row" className="w-72 py-1.5 pr-4 text-left font-normal">
              {zone.name} <span className="text-muted-foreground">{zone.words}</span>
            </th>
            <td className="py-1.5">
              <div className="flex items-center gap-2">
                <div
                  aria-hidden
                  className="h-3.5 min-w-px rounded-r bg-input"
                  style={{ width: `calc((100% - 4rem) * ${zones[i] / most})` }}
                />
                <span className="tabular-nums">{clock(zones[i])}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const MOMENTS = ['Kickoff', 'Half time', 'Second half starts', 'Full time']
const SOURCE = {
  saved: 'As you saved them.',
  movement: 'Worked out from how you moved. Check them, and save.',
  clock: 'From the kickoff time and the length of the halves. Check them, and save.',
}

function HalvesForm({
  id,
  track,
  halves,
  from,
  changed,
  onChange,
}: {
  id: number
  track: MatchTrack
  halves: Halves
  from: keyof typeof SOURCE
  changed: boolean
  onChange: (h: Halves | null) => void
}) {
  const db = useDb()
  const save = useWrite(async (h: Halves) => {
    await saveHalves(db, id, track.startedAt, h, changed || from !== 'movement' ? 'manual' : 'detected')
  })
  const set = (moment: number, at: number) =>
    // The others make way, so they always stay in order.
    onChange(halves.map((h, i) => (i < moment ? Math.min(h, at) : i > moment ? Math.max(h, at) : at)) as Halves)
  return (
    <section aria-labelledby="halves" className="max-w-3xl">
      <h2 id="halves" className="text-lg font-semibold">
        Halves
      </h2>
      <p className="mb-3 text-muted-foreground">{changed ? 'Not saved yet.' : SOURCE[from]}</p>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-2">
        {MOMENTS.map((name, i) => {
          const time = formatTime(track.startedAt + halves[i], track.timeZone)
          return (
            <label key={name} className="col-span-3 grid grid-cols-subgrid items-center">
              {name}
              <input
                type="range"
                className="accent-primary"
                min={0}
                max={track.endedAt - track.startedAt}
                step={10_000}
                value={halves[i]}
                aria-valuetext={time}
                onChange={(e) => set(i, Number(e.target.value))}
              />
              <span className="w-20 text-right tabular-nums">{time}</span>
            </label>
          )
        })}
      </div>
      {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          disabled={(!changed && from === 'saved') || save.isPending}
          onClick={() => save.mutate(halves, { onSuccess: () => onChange(null) })}
        >
          Save halves
        </Button>
        {changed && (
          <Button size="sm" variant="outline" onClick={() => onChange(null)}>
            Undo changes
          </Button>
        )}
      </div>
    </section>
  )
}
