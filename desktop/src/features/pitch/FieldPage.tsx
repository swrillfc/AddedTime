import { useQuery } from '@tanstack/react-query'
import { type SubmitEvent, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useDb } from '@/app/DbGate'
import { Page } from '@/app/Shell'
import { useWrite } from '@/app/useWrite'
import { Field } from '@/components/form/Field'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { type FieldDetail, getField, matchTrack, saveCorners } from '@/db/pitches'
import { clean } from '@/domain/telemetry/movement'
import { calibrate, type Corners, middle, rectangle, toCorners, YARD } from '@/domain/telemetry/pitch'
import { parseLocation, type Place } from '@/domain/weather'
import { PitchMap } from './PitchMap'

/** To about four inches. */
const words = ({ lat, lng }: Place) => `${lat.toFixed(6)}, ${lng.toFixed(6)}`

export function FieldPage() {
  const id = Number(useParams().id)
  const db = useDb()
  const { data, error } = useQuery({
    queryKey: ['field', id],
    queryFn: async () => {
      const field = await getField(db, id)
      const points = field?.recordedMatchId ? clean((await matchTrack(db, field.recordedMatchId))?.points ?? []) : []
      const every = Math.ceil(points.length / 1500)
      return { field, track: points.filter((_, i) => i % every === 0).map(({ lat, lng }) => ({ lat, lng })) }
    },
  })
  if (error)
    return (
      <Page title="Field">
        <ErrorNote what="This field could not be read." error={error} />
      </Page>
    )
  if (!data) return null
  if (!data.field)
    return (
      <Page title="Field">
        <p>
          This field no longer exists. <Link to="/pitch">See all fields</Link>
        </p>
      </Page>
    )
  return (
    <Page title={`${data.field.venue}, ${data.field.field}`}>
      <CornerForm key={id} id={id} field={data.field} track={data.track} />
    </Page>
  )
}

/** The middle value, so a drive home in the recording does not pull it away. */
const usual = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)]

function CornerForm({ id, field, track }: { id: number; field: FieldDetail; track: Place[] }) {
  const db = useDb()
  const navigate = useNavigate()
  const start = useMemo((): { centre: Place; corners: Corners } | null => {
    const centre = field.corners
      ? middle(field.corners)
      : track.length
        ? { lat: usual(track.map((p) => p.lat)), lng: usual(track.map((p) => p.lng)) }
        : field.place
    return centre && { centre, corners: field.corners ?? rectangle(centre) }
  }, [field, track])
  const [typed, setTyped] = useState(() => start?.corners.map(words) ?? ['', '', '', ''])
  const [changed, setChanged] = useState(false)
  const [tried, setTried] = useState(false)

  const read = toCorners(typed)
  const fitted = read.ok ? calibrate(read.values) : null
  const errors: Record<string, string> = read.ok ? {} : read.errors
  const save = useWrite(async (corners: Corners) => {
    const result = calibrate(corners)
    if (result.ok) await saveCorners(db, id, result.values)
  })
  const change = (corner: number, text: string) => {
    setChanged(true)
    setTyped((all) => all.map((t, i) => (i === corner ? text : t)))
  }
  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    setTried(true)
    if (!read.ok || !fitted?.ok || save.isPending) return
    const saved = await save.mutateAsync(read.values).then(
      () => true,
      () => false,
    ) // an error is shown below
    if (saved) navigate(-1)
  }
  const yards = (m: number) => Math.round(m / YARD)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <p className="max-w-prose text-muted-foreground">
        Put the four points on the corners of the pitch, in any order.
        {track.length > 0 && ' The blue line is where you went in a match here.'}
        {!start &&
          ' This venue has no location yet, so paste the corners below, or add a location under Settings, Venues.'}
      </p>
      {start && (
        <PitchMap
          centre={start.centre}
          corners={typed.map((t) => {
            const place = parseLocation(t)
            return place.ok ? place.value : null
          })}
          track={track}
          onMove={(corner, to) => change(corner, words(to))}
        />
      )}
      <fieldset className="grid max-w-3xl grid-cols-2 gap-4">
        <legend className="mb-2">Or paste each corner from Apple Maps, as coordinates or a link</legend>
        {typed.map((text, i) => (
          <Field key={i} label={`Corner ${i + 1}`} error={tried || text ? errors[i] : undefined}>
            {(a11y) => <Input {...a11y} value={text} onChange={(e) => change(i, e.target.value)} autoComplete="off" />}
          </Field>
        ))}
      </fieldset>
      <p role="status" className={fitted?.ok ? '' : 'text-caution'}>
        {fitted?.ok && `This pitch is ${yards(fitted.values.length)} by ${yards(fitted.values.width)} yards.`}
        {fitted?.ok && fitted.values.rms > 3 && (
          <span className="text-caution"> The corners are not quite a rectangle. Check them before saving.</span>
        )}
        {fitted && !fitted.ok && fitted.errors.corners}
      </p>
      {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
      <div className="flex gap-2">
        <Button type="submit" disabled={!changed || save.isPending || (fitted !== null && !fitted.ok)}>
          Save corners
        </Button>
        <Button variant="outline" onClick={() => navigate(-1)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
