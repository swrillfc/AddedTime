import { useMutation } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { type SubmitEvent, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Field, useFocusOnError } from '@/components/form/Field'
import { options } from '@/components/form/options'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input, Select } from '@/components/ui/input'
import { saveVenue } from '@/db/venues'
import { SURFACES, type Surface } from '@/domain/matches/values'
import type { FieldRow, Venue, VenueDraft } from '@/domain/venues'
import { addressUrl, formatLocation, foundAddress } from '@/domain/weather'
import { fetchJson } from '@/features/weather/useWeather'

const startingDraft = (venue?: Venue): VenueDraft => ({
  name: venue?.name ?? '',
  address: venue?.address ?? '',
  location: venue?.lat != null && venue.lng != null ? formatLocation({ lat: venue.lat, lng: venue.lng }) : '',
  roundTripMiles: String(venue?.round_trip_miles ?? ''),
  notes: venue?.notes ?? '',
  fields: venue?.fields ?? [{ name: 'Main', surface: 'grass' }],
})

export function VenueDialog({
  venue,
  onSaved,
  onClose,
}: {
  venue?: Venue
  onSaved?: (name: string) => void
  onClose: () => void
}) {
  const db = useDb()
  const save = useWrite((draft: VenueDraft) => saveVenue(db, draft, venue?.id))
  const [draft, setDraft] = useState(() => startingDraft(venue))
  const [dirty, setDirty] = useState(false)
  const form = useFocusOnError(save.data)
  const errors = save.data && !save.data.ok ? save.data.errors : {}

  const change = (part: Partial<VenueDraft>) => {
    setDirty(true)
    setDraft((d) => ({ ...d, ...part }))
  }
  const changeField = (i: number, part: Partial<FieldRow>) =>
    change({ fields: draft.fields.map((f, j) => (j === i ? { ...f, ...part } : f)) })

  const find = useMutation({
    mutationFn: async (address: string) => foundAddress(await fetchJson(addressUrl(address))),
    onSuccess: (found) => found && change({ location: formatLocation(found.place) }),
  })

  const search = [draft.name, draft.address].map((t) => t.trim()).filter(Boolean).join(', ')
  const maps = useMutation({
    mutationFn: (search: string) =>
      invoke('open_in_maps', { search }).catch((e) => {
        throw new Error(String(e))
      }),
  })

  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    if (save.isPending) return
    const result = await save.mutateAsync(draft).catch(() => null) // shown below
    if (!result?.ok) return
    onSaved?.(result.values.name)
    onClose()
  }

  const text = (label: string, key: 'name' | 'address' | 'location' | 'roundTripMiles' | 'notes') => (
    <Field label={label} error={errors[key]} required={key === 'name'}>
      {(a11y) => (
        <Input
          {...a11y}
          value={draft[key]}
          onChange={(e) => change({ [key]: e.target.value })}
          autoComplete="off"
          inputMode={key === 'roundTripMiles' ? 'decimal' : undefined}
        />
      )}
    </Field>
  )

  return (
    <Dialog title={venue ? 'Edit venue' : 'Add venue'} onClose={onClose} dirty={dirty}>
      <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {text('Name', 'name')}
        {text('Address', 'address')}
        <div className="flex flex-col items-start gap-2">
          <div className="w-full">{text('Location (latitude, longitude)', 'location')}</div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!draft.address.trim() || find.isPending}
              onClick={() => {
                maps.reset()
                find.mutate(draft.address)
              }}
            >
              Find from address
            </Button>
            <Button variant="outline" size="sm" disabled={!search} onClick={() => {
                find.reset()
                maps.mutate(search)
              }}>
              Look up in Apple Maps
            </Button>
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {find.data && `Found ${find.data.address}.`}
            {find.data === null &&
              'This address was not found. It needs a street and town. For a park, use Apple Maps.'}
            {maps.isSuccess && 'In Maps, choose the place, copy its link or coordinates, and paste it above.'}
            {maps.error && `Apple Maps could not be opened. ${maps.error.message}`}
            {find.error && `The address could not be looked up. ${find.error.message}`}
          </p>
        </div>
        {text('Round trip from home (miles)', 'roundTripMiles')}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5">Fields</legend>
          {draft.fields.map((field, i) => (
            <div key={i}>
              <div className="flex gap-2">
                <Input
                  aria-label={`Field ${i + 1} name`}
                  aria-invalid={errors[`fields.${i}`] ? true : undefined}
                  value={field.name}
                  onChange={(e) => changeField(i, { name: e.target.value })}
                  autoComplete="off"
                />
                <Select
                  aria-label={`Field ${i + 1} surface`}
                  className="w-28"
                  value={field.surface}
                  onChange={(e) => changeField(i, { surface: e.target.value as Surface })}
                >
                  {options(SURFACES)}
                </Select>
                <Button
                  variant="ghost"
                  aria-label={`Remove field ${i + 1}`}
                  disabled={draft.fields.length === 1}
                  onClick={() => change({ fields: draft.fields.filter((_, j) => j !== i) })}
                >
                  Remove
                </Button>
              </div>
              {errors[`fields.${i}`] && <p className="mt-1 text-sm text-caution">{errors[`fields.${i}`]}</p>}
            </div>
          ))}
          {errors.fields && (
            <p role="alert" className="text-sm text-caution">
              {errors.fields}
            </p>
          )}
          <Button
            variant="outline"
            className="self-start"
            onClick={() => change({ fields: [...draft.fields, { name: '', surface: 'grass' }] })}
          >
            Add field
          </Button>
        </fieldset>
        {text('Notes', 'notes')}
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
