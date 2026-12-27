import type { Checked } from '@/domain/checked'
import {
  checkRenewal,
  type Registration,
  type RegistrationDraft,
  type RegistrationValues,
  type Requirement,
  type RequirementDraft,
  type RequirementValues,
  type Term,
  validateRegistration,
  validateRequirement,
} from '@/domain/registrations'
import { filesOf } from './finances'
import type { Db, Param, Statement } from './types'

const COLUMNS = [
  'name', 'member_no', 'grade', 'website', 'notes', 'starts_on', 'expires_on', 'renew_from', 'term_months', 'fee_cents',
] as const

export async function listRegistrations(db: Db): Promise<Registration[]> {
  const rows = await db.select<Omit<Registration, 'leagueIds' | 'terms'>>(
    `SELECT id, archived, ${COLUMNS.join(', ')},
            (SELECT count(*) FROM matches m JOIN league_registrations lr ON lr.league_id = m.league_id
             WHERE lr.registration_id = r.id AND m.status = 'scheduled' AND m.match_date > r.expires_on) AS matchesAfter
     FROM registrations r ORDER BY name COLLATE NOCASE`,
  )
  const leagues = await db.select<{ registration_id: number; league_id: number }>(
    'SELECT registration_id, league_id FROM league_registrations ORDER BY league_id',
  )
  const terms = await db.select<Term & { registration_id: number }>(
    `SELECT id, registration_id, member_no, grade, starts_on, expires_on, fee_cents FROM registration_terms
     ORDER BY expires_on DESC, id DESC`,
  )
  return rows.map((r) => ({
    ...r,
    leagueIds: leagues.filter((l) => l.registration_id === r.id).map((l) => l.league_id),
    terms: terms.filter((t) => t.registration_id === r.id),
  }))
}

function write(values: RegistrationValues, id?: number): Statement[] {
  const params: Param[] = COLUMNS.map((c) => values[c])
  const self = id ?? { $ref: 0 }
  return [
    id === undefined
      ? { sql: `INSERT INTO registrations (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`, params }
      : { sql: `UPDATE registrations SET ${COLUMNS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, params: [...params, id] },
    ...(id === undefined ? [] : [{ sql: 'DELETE FROM league_registrations WHERE registration_id = ?', params: [id] }]),
    ...values.leagueIds.map((league) => ({
      sql: 'INSERT INTO league_registrations (registration_id, league_id) VALUES (?, ?)',
      params: [self, league],
    })),
  ]
}

export async function saveRegistration(db: Db, draft: RegistrationDraft, id?: number): Promise<Checked<RegistrationValues>> {
  const result = validateRegistration(draft, await listRegistrations(db), id)
  if (result.ok) await db.batch(write(result.values, id))
  return result
}

/** Keeps the period that ends as history, then saves the new one. */
export async function renewRegistration(db: Db, draft: RegistrationDraft, id: number): Promise<Checked<RegistrationValues>> {
  const all = await listRegistrations(db)
  const result = validateRegistration(draft, all, id)
  if (!result.ok) return result
  const errors = checkRenewal(result.values, all.find((r) => r.id === id)?.expires_on ?? null)
  if (Object.keys(errors).length) return { ok: false, errors }
  await db.batch([
    {
      sql: `INSERT INTO registration_terms (registration_id, member_no, grade, starts_on, expires_on, fee_cents)
            SELECT id, member_no, grade, starts_on, expires_on, fee_cents FROM registrations WHERE id = ?`,
      params: [id],
    },
    ...write(result.values, id),
  ])
  return result
}

const run = async (db: Db, sql: string, params: Param[]) => void (await db.batch([{ sql, params }]))

export const removeTerm = (db: Db, id: number) => run(db, 'DELETE FROM registration_terms WHERE id = ?', [id])
export const setRegistrationArchived = (db: Db, id: number, archived: boolean) =>
  run(db, 'UPDATE registrations SET archived = ? WHERE id = ?', [archived, id])
/** Both give the files that went with it. */
export async function deleteRegistration(db: Db, id: number): Promise<string[]> {
  const files = await filesOf(db, { registration: id })
  await run(db, 'DELETE FROM registrations WHERE id = ?', [id])
  return files.map((f) => f.relPath)
}
export async function deleteRequirement(db: Db, id: number): Promise<string[]> {
  const files = await filesOf(db, { requirement: id })
  await run(db, 'DELETE FROM requirements WHERE id = ?', [id])
  return files.map((f) => f.relPath)
}

export async function listRequirements(db: Db): Promise<Requirement[]> {
  const rows = await db.select<Omit<Requirement, 'registrationIds'>>(
    `SELECT id, name, expires_on, website, notes,
            (SELECT count(DISTINCT m.id) FROM registration_requirements rr
             JOIN registrations r ON r.id = rr.registration_id AND r.archived = 0
             JOIN league_registrations lr ON lr.registration_id = r.id
             JOIN matches m ON m.league_id = lr.league_id
             WHERE rr.requirement_id = q.id AND m.status = 'scheduled' AND m.match_date > q.expires_on) AS matchesAfter
     FROM requirements q ORDER BY name COLLATE NOCASE`,
  )
  const links = await db.select<{ registration_id: number; requirement_id: number }>(
    'SELECT registration_id, requirement_id FROM registration_requirements ORDER BY registration_id',
  )
  return rows.map((q) => ({
    ...q,
    registrationIds: links.filter((l) => l.requirement_id === q.id).map((l) => l.registration_id),
  }))
}

export async function saveRequirement(db: Db, draft: RequirementDraft, id?: number): Promise<Checked<RequirementValues>> {
  const result = validateRequirement(draft, await listRequirements(db), id)
  if (!result.ok) return result
  const { name, expires_on, website, notes, registrationIds } = result.values
  const params = [name, expires_on, website, notes]
  await db.batch([
    id === undefined
      ? { sql: 'INSERT INTO requirements (name, expires_on, website, notes) VALUES (?, ?, ?, ?)', params }
      : { sql: 'UPDATE requirements SET name = ?, expires_on = ?, website = ?, notes = ? WHERE id = ?', params: [...params, id] },
    ...(id === undefined ? [] : [{ sql: 'DELETE FROM registration_requirements WHERE requirement_id = ?', params: [id] }]),
    ...registrationIds.map((registration) => ({
      sql: 'INSERT INTO registration_requirements (requirement_id, registration_id) VALUES (?, ?)',
      params: [id ?? { $ref: 0 }, registration],
    })),
  ])
  return result
}
