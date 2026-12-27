import type { Checked } from '@/domain/checked'
import { type FieldRow, type Venue, type VenueDraft, type VenueValues, validateVenue } from '@/domain/venues'
import { count } from '@/lib/format'
import type { Db, Statement } from './types'

export async function listVenues(db: Db, { includeArchived = false } = {}): Promise<Venue[]> {
  const venues = await db.select<Omit<Venue, 'fields'>>(
    `SELECT id, name, address, lat, lng, round_trip_miles, notes, archived FROM venues
     ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY name COLLATE NOCASE`,
  )
  const fields = await db.select<Required<FieldRow> & { venue_id: number }>(
    'SELECT id, venue_id, name, surface FROM fields ORDER BY id',
  )
  return venues.map((v) => ({
    ...v,
    fields: fields.filter((f) => f.venue_id === v.id).map(({ id, name, surface }) => ({ id, name, surface })),
  }))
}

export async function saveVenue(db: Db, draft: VenueDraft, id?: number): Promise<Checked<VenueValues>> {
  const all = await listVenues(db, { includeArchived: true })
  const result = validateVenue(draft, all, id)
  if (!result.ok) return result
  const { name, address, place, roundTripMiles, notes, fields } = result.values
  const params = [name, address, place?.lat ?? null, place?.lng ?? null, roundTripMiles, notes]

  const addField = (field: FieldRow, venue: number | { $ref: number }): Statement => ({
    sql: 'INSERT INTO fields (venue_id, name, surface) VALUES (?, ?, ?)',
    params: [venue, field.name, field.surface],
  })

  if (id === undefined) {
    await db.batch([
      { sql: 'INSERT INTO venues (name, address, lat, lng, round_trip_miles, notes) VALUES (?, ?, ?, ?, ?, ?)', params },
      ...fields.map((f) => addField(f, { $ref: 0 })),
    ])
    return result
  }

  const before = all.find((v) => v.id === id)?.fields ?? []
  const removed = before.filter((f) => !fields.some((kept) => kept.id === f.id))
  for (const field of removed) {
    const used = await matchesOn(db, 'field_id = ?', field.id)
    if (used)
      return {
        ok: false,
        errors: { fields: `${field.name} cannot be removed. Used by ${count(used, 'match', 'matches')}.` },
      }
  }
  const kept = fields.filter((f) => f.id !== undefined)
  await db.batch([
    { sql: 'UPDATE venues SET name = ?, address = ?, lat = ?, lng = ?, round_trip_miles = ?, notes = ? WHERE id = ?', params: [...params, id] },
    ...removed.map((f) => ({ sql: 'DELETE FROM fields WHERE id = ?', params: [f.id] })),
    // Out of the way first, so two fields can trade names.
    { sql: "UPDATE fields SET name = '~' || id WHERE venue_id = ?", params: [id] },
    ...kept.map((f) => ({ sql: 'UPDATE fields SET name = ?, surface = ? WHERE id = ?', params: [f.name, f.surface, f.id!] })),
    ...fields.filter((f) => f.id === undefined).map((f) => addField(f, id)),
  ])
  return result
}

async function matchesOn(db: Db, where: string, id: number): Promise<number> {
  const [{ n }] = await db.select<{ n: number }>(`SELECT count(*) AS n FROM matches WHERE ${where}`, [id])
  return n
}

export async function setVenueArchived(db: Db, id: number, archived: boolean): Promise<void> {
  await db.batch([{ sql: 'UPDATE venues SET archived = ? WHERE id = ?', params: [archived, id] }])
}

/** Deletes only a venue without matches; otherwise says how many there are. */
export async function deleteVenue(db: Db, id: number): Promise<{ deleted: boolean; usedBy: number }> {
  const usedBy = await matchesOn(db, 'field_id IN (SELECT id FROM fields WHERE venue_id = ?)', id)
  if (usedBy) return { deleted: false, usedBy }
  await db.batch([{ sql: 'DELETE FROM venues WHERE id = ?', params: [id] }])
  return { deleted: true, usedBy: 0 }
}
