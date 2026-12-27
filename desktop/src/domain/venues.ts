import { blankToNull, type Checked, checked, sameName } from './checked'
import type { Surface } from './matches/values'

export type FieldRow = { id?: number; name: string; surface: Surface }
export type Venue = {
  id: number
  name: string
  address: string | null
  round_trip_miles: number | null
  notes: string | null
  archived: 0 | 1
  fields: Required<FieldRow>[]
}
export type VenueDraft = {
  name: string
  address: string
  roundTripMiles: string
  notes: string
  fields: FieldRow[]
}
export type VenueValues = {
  name: string
  address: string | null
  roundTripMiles: number | null
  notes: string | null
  fields: FieldRow[]
}

export function validateVenue(draft: VenueDraft, others: Venue[], id?: number): Checked<VenueValues> {
  const errors: Record<string, string> = {}
  const name = draft.name.trim()
  const clash = others.find((v) => v.id !== id && sameName(v.name, name))
  if (!name) errors.name = 'Required'
  else if (clash) errors.name = clash.archived ? 'Already in this list (archived)' : 'Already in this list'

  const miles = draft.roundTripMiles.trim()
  if (miles && !/^\d+(\.\d+)?$/.test(miles)) errors.roundTripMiles = 'Enter miles, such as 42.5'

  if (!draft.fields.length) errors.fields = 'Add at least one field'
  draft.fields.forEach((field, i) => {
    if (!field.name.trim()) errors[`fields.${i}`] = 'Required'
    else if (draft.fields.slice(0, i).some((f) => sameName(f.name, field.name)))
      errors[`fields.${i}`] = 'Already in this list'
  })

  return checked(
    {
      name,
      address: blankToNull(draft.address),
      roundTripMiles: miles ? Number(miles) : null,
      notes: blankToNull(draft.notes),
      fields: draft.fields.map((f) => ({ ...f, name: f.name.trim() })),
    },
    errors,
  )
}
