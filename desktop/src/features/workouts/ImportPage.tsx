import { invoke } from '@tauri-apps/api/core'
import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useDb } from '@/app/DbGate'
import { Page } from '@/app/Shell'
import { useWrite } from '@/app/useWrite'
import { Delete } from '@/components/form/Delete'
import { FormDialog } from '@/components/form/FormDialog'
import { Action, Actions, Cell, Table } from '@/components/Table'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import type { Db } from '@/db/types'
import {
  deleteWorkout,
  linkWorkout,
  listWorkouts,
  matchesNear,
  type NearMatch,
  savedTimes,
  saveWorkouts,
  type WorkoutRow,
} from '@/db/workouts'
import { type Entry, unpack } from '@/domain/telemetry/archive'
import { ACCEPT, readWorkouts } from '@/domain/telemetry/read'
import { alreadyThere, matchesDuring, type Workout } from '@/domain/telemetry/workout'
import { formatDate, formatTime, toLocal } from '@/domain/time'
import { miles } from '@/features/finances/DrivesTab'
import { deleteFiles } from '@/features/finances/Files'
import { count } from '@/lib/format'

const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone
const METRES = 1609.344

const duration = (ms: number) => {
  const minutes = Math.round(ms / 60_000)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}
const when = (at: number) => `${formatDate(toLocal(at, HERE).date)}, ${formatTime(at, HERE)}`
const beats = (n: number | null) => (n === null ? '' : Math.round(n))

type Found = { workout: Workout; near: NearMatch[]; suggested: number[]; matchIds: number[] }
type Chosen = { key: string; name: string; data: Uint8Array<ArrayBuffer>; found: Found[]; problem: string | null }

const ALREADY = 'This recording is already here.'

async function look(db: Db, key: string, { name, read }: Entry, others: Workout[]): Promise<Chosen> {
  try {
    const data = await read()
    const saved = [...(await savedTimes(db)), ...others]
    const workouts = (await readWorkouts(name, data)).filter((w) => !alreadyThere(w, saved))
    if (!workouts.length) throw new Error(ALREADY)
    const found: Found[] = []
    for (const workout of workouts) {
      const near = await matchesNear(db, workout.startedAt, workout.endedAt)
      const suggested = matchesDuring(workout, near)
      found.push({ workout, near, suggested, matchIds: suggested })
    }
    return { key, name, data, found, problem: null }
  } catch (e) {
    return { key, name, data: new Uint8Array(), found: [], problem: (e as Error).message }
  }
}

async function keep(db: Db, { name, data, found }: Chosen): Promise<void> {
  const file = await invoke<{ relPath: string; sha256: string }>('keep_workout', data, {
    headers: { kind: found[0].workout.source },
  }).catch((e) => {
    throw new Error(String(e))
  })
  try {
    await saveWorkouts(db, { ...file, name }, found)
  } catch (e) {
    await deleteFiles([file.relPath])
    throw e
  }
}

export function ImportPage() {
  const db = useDb()
  const input = useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = useState<Chosen[]>([])
  const [reading, setReading] = useState<string | null>(null)
  /** What was in a ZIP but is not offered. */
  const [leftOut, setLeftOut] = useState<string[]>([])
  const [added, setAdded] = useState(0)

  const read = async (files: File[]) => {
    setReading('Reading the files.')
    setAdded(0)
    setLeftOut([])
    // One at a time, so the window stays usable with a season of files.
    const all: Chosen[] = []
    for (const file of files) {
      const key = `${file.name} ${file.size} ${file.lastModified}`
      const lookAt = (entry: Entry, i = 0) =>
        look(
          db,
          `${key} ${i}`,
          entry,
          all.flatMap((c) => c.found.map((f) => f.workout)),
        )
      try {
        const entries = await unpack(file)
        if (entries.length === 1) all.push(await lookAt(entries[0]))
        else {
          // A whole history: only what was recorded during a match belongs here.
          const counts = { matched: 0, already: 0, unreadable: 0 }
          for (const [i, entry] of entries.entries()) {
            setReading(
              `Reading ${(i + 1).toLocaleString('en-US')} of ${count(entries.length, 'recording')} in ${file.name}.`,
            )
            const one = await lookAt(entry, i)
            const found = one.found.filter((f) => f.suggested.length)
            if (found.length) {
              all.push({ ...one, found })
              setChosen([...all])
              counts.matched++
            } else if (one.problem === ALREADY) counts.already++
            else if (one.problem) counts.unreadable++
          }
          const words = [
            `${counts.matched} of ${count(entries.length, 'recording')} ${counts.matched === 1 ? 'was' : 'were'} made during a match.`,
            'The others were left out.',
            counts.already > 0 && `${counts.already} ${counts.already === 1 ? 'was' : 'were'} already here.`,
            counts.unreadable > 0 && `${counts.unreadable} could not be read.`,
          ]
          setLeftOut((said) => [...said, words.filter(Boolean).join(' ')])
        }
      } catch (e) {
        all.push({ key, name: file.name, data: new Uint8Array(), found: [], problem: (e as Error).message })
      }
      setChosen([...all])
    }
    setReading(null)
  }
  const save = useWrite(async () => {
    let n = 0
    const left: Chosen[] = []
    for (const file of chosen) {
      if (file.problem) {
        left.push(file)
        continue
      }
      try {
        await keep(db, file)
        n += file.found.length
      } catch (e) {
        left.push({ ...file, found: [], problem: (e as Error).message })
      }
    }
    setChosen(left)
    setAdded(n)
  })
  const ready = chosen.reduce((n, c) => n + c.found.length, 0)
  const pick = (key: string, index: number, matchIds: number[]) =>
    setChosen((all) =>
      all.map((c) =>
        c.key === key ? { ...c, found: c.found.map((f, i) => (i === index ? { ...f, matchIds } : f)) } : c,
      ),
    )

  return (
    <Page
      title="Integrations / Import"
      action={
        <Button disabled={reading !== null || save.isPending} onClick={() => input.current?.click()}>
          Choose watch files
        </Button>
      }
    >
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={ACCEPT}
        aria-label="Watch files"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = '' // so the same file can be chosen again
          if (files.length) read(files)
        }}
      />
      {leftOut.map((words) => (
        <p key={words} role="status" className="mb-4">
          {words}
        </p>
      ))}
      {chosen.length > 0 && (
        <section aria-label="Chosen files" className="mb-12 max-w-4xl">
          <ul className="mb-4">
            {chosen.map((c) => (
              <li key={c.key} className="border-t py-3 first:border-t-0">
                <p className="font-medium break-words">{c.name}</p>
                {c.problem && <p className="text-caution">{c.problem}</p>}
                {c.found.map((f, i) => (
                  <Review key={f.workout.startedAt} found={f} onChange={(ids) => pick(c.key, i, ids)} />
                ))}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            {ready > 0 && (
              <Button disabled={reading !== null || save.isPending} onClick={() => save.mutate(undefined)}>
                {save.isPending ? 'Importing' : `Import ${count(ready, 'recording')}`}
              </Button>
            )}
            <Button variant="outline" disabled={reading !== null || save.isPending} onClick={() => setChosen([])}>
              {ready ? 'Cancel' : 'Clear'}
            </Button>
          </div>
        </section>
      )}
      <p role="status" className="mb-4 empty:hidden">
        {reading ?? (added > 0 && `${count(added, 'recording')} imported.`)}
      </p>
      <Recordings />
      <Help />
    </Page>
  )
}

function Review({
  found: { workout: w, near, matchIds },
  onChange,
}: {
  found: Found
  onChange: (ids: number[]) => void
}) {
  const facts = [
    when(w.startedAt),
    duration(w.endedAt - w.startedAt),
    w.distanceM !== null && miles(w.distanceM / METRES),
    w.avgHr !== null && `average heart rate ${beats(w.avgHr)}`,
  ].filter(Boolean)
  return (
    <div className="mt-1">
      <p className="text-muted-foreground">{facts.join(', ')}</p>
      {!w.hasGps && <p className="text-caution">No GPS positions, so this one cannot make a heatmap.</p>}
      <MatchChoice near={near} chosen={matchIds} onChange={onChange} />
    </div>
  )
}

function MatchChoice({
  near,
  chosen,
  onChange,
}: {
  near: NearMatch[]
  chosen: number[]
  onChange: (ids: number[]) => void
}) {
  if (!near.length)
    return (
      <p className="mt-1 text-muted-foreground">
        No match around this time. Once there is one, use Matches in the list below.
      </p>
    )
  return (
    <fieldset className="mt-1.5">
      <legend className="text-sm text-muted-foreground">Recorded during</legend>
      {near.map((m) => (
        <label key={m.id} className="flex items-center gap-2 py-1">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={chosen.includes(m.id)}
            onChange={(e) => onChange(e.target.checked ? [...chosen, m.id] : chosen.filter((id) => id !== m.id))}
          />
          {m.home} vs. {m.away}
          <span className="text-muted-foreground">
            {formatDate(m.date)}
            {m.kickoffAt === null ? ', no kickoff time' : `, ${formatTime(m.kickoffAt, m.timeZone)}`}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function Recordings() {
  const db = useDb()
  const { data, error } = useQuery({ queryKey: ['workouts'], queryFn: () => listWorkouts(db) })
  const [open, setOpen] = useState<{ kind: 'link' | 'delete'; row: WorkoutRow } | null>(null)
  if (error) return <ErrorNote what="Your recordings could not be read." error={error} />
  if (!data) return null
  if (!data.length) return <p className="mb-12 text-muted-foreground">No recordings yet.</p>
  return (
    <section aria-label="Recordings" className="mb-12">
      <h2 className="mb-3 text-lg font-semibold">{count(data.length, 'recording')}</h2>
      <Table
        heads={['Started', 'Match', 'Length', 'Distance', 'Average HR', 'Highest HR']}
        right={['Length', 'Distance', 'Average HR', 'Highest HR']}
      >
        {data.map((w) => (
          <tr key={w.id} className="border-b">
            <Cell className="whitespace-nowrap tabular-nums">{when(w.startedAt)}</Cell>
            <Cell>
              {w.matches.map((m) => (
                <Link key={m.id} to={`/matches/${m.id}`} className="block hover:underline">
                  {m.home} vs. {m.away}
                </Link>
              ))}
              {!w.matches.length && <span className="text-muted-foreground">None</span>}
              {!w.hasGps && <span className="block text-sm text-muted-foreground">No GPS</span>}
            </Cell>
            <Cell right>{duration(w.endedAt - w.startedAt)}</Cell>
            <Cell right>{w.distanceM !== null && miles(w.distanceM / METRES)}</Cell>
            <Cell right>{beats(w.avgHr)}</Cell>
            <Cell right>{beats(w.maxHr)}</Cell>
            <Actions>
              <Action name="Matches" of={when(w.startedAt)} onClick={() => setOpen({ kind: 'link', row: w })} />
              <Action name="Delete" of={when(w.startedAt)} onClick={() => setOpen({ kind: 'delete', row: w })} />
            </Actions>
          </tr>
        ))}
      </Table>
      {open?.kind === 'link' && <LinkDialog row={open.row} onClose={() => setOpen(null)} />}
      {open?.kind === 'delete' && (
        <Delete
          name={`the recording from ${when(open.row.startedAt)}`}
          remove={async () => deleteFiles(await deleteWorkout(db, open.row.id))}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  )
}

function LinkDialog({ row, onClose }: { row: WorkoutRow; onClose: () => void }) {
  const db = useDb()
  const { data: near, error } = useQuery({
    queryKey: ['workouts', 'near', row.id],
    queryFn: () => matchesNear(db, row.startedAt, row.endedAt),
  })
  if (error) return <ErrorNote what="Your matches could not be read." error={error} />
  if (!near) return null
  return (
    <FormDialog
      title={`Matches for ${when(row.startedAt)}`}
      start={{ ids: row.matches.map((m) => m.id) }}
      save={async ({ ids }) => {
        await linkWorkout(db, row.id, ids)
        return { ok: true as const, values: ids }
      }}
      onClose={onClose}
    >
      {({ draft, change }) => <MatchChoice near={near} chosen={draft.ids} onChange={(ids) => change({ ids })} />}
    </FormDialog>
  )
}

const Help = () => (
  <section aria-label="Where to find the files" className="max-w-prose border-t pt-6 text-muted-foreground">
    <h2 className="mb-2 font-semibold text-foreground">Where to find the files</h2>
    <p>
      The app reads FIT, GPX and TCX files, and ZIPs with them inside. FIT is the best choice when there is one, because
      it holds everything the watch measured. On the Garmin Connect website, open the activity and choose Export
      Original. The Apple Watch needs an app that exports workouts as files.
    </p>
    <p className="mt-2">
      For everything on Strava at once, open Settings, then My Account on the Strava website, and request a download of
      your account. Strava emails you when the ZIP is ready. Choose it here as it is: only recordings made during a
      match are offered, so add your matches first.
    </p>
    <p className="mt-2">Files stay on this Mac, and a copy is kept with your backups.</p>
  </section>
)
