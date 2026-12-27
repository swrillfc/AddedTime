import { emptyEvent } from '@/domain/matches/events'
import { emptyMatch, type MatchDraft } from '@/domain/matches/match'
import { STANDARD } from '@/domain/reports/definition'
import { renderText } from '@/domain/reports/render'
import { deleteEvent, saveEvent } from './events'
import { saveMatch } from './matches'
import { getMatchFacts, getReport, saveReport, startReport } from './reports'
import { finalize, listVersions, logActivity, pendingChanges, withCorrections } from './reportVersions'
import { getReferee, saveReferee } from './settings'
import { saveRow } from './taxonomies'
import { createTestDb } from './testDb'
import type { Db } from './types'

const match = (over: Partial<MatchDraft> = {}): MatchDraft => ({
  ...emptyMatch('2026-09-12', 'America/New_York'),
  status: 'completed',
  time: '14:30',
  leagueId: '1',
  ageGroupId: '5',
  fieldId: '1',
  myRoleId: '1',
  home: 'Lakeside',
  away: 'Ridgeview',
  score: { ...emptyMatch('', '').score, ft: { home: '2', away: '1' } },
  crew: [{ name: 'Jordan Example', roleId: '2', email: 'j@example.com' }],
  ...over,
})
const sql = (db: Db, text: string) => db.batch([{ sql: text, params: [] }])

async function setup(): Promise<{ db: Db; report: number }> {
  const db = createTestDb()
  await sql(db, "INSERT INTO leagues (name) VALUES ('Piedmont'), ('Other')")
  await sql(db, "INSERT INTO venues (name) VALUES ('Example Park')")
  await sql(db, "INSERT INTO fields (venue_id, name) VALUES (1, 'Field 3')")
  await saveReferee(db, { name: 'Alex Sample', email: 'alex@example.com' })
  await saveMatch(db, match())
  const card = { ...emptyEvent('card'), period: '1H', minute: '38', side: 'home' as const, personNumber: '4', personName: 'Taylor' }
  await saveEvent(db, 1, { ...card, card: 'yellow', codeId: '1' })
  return { db, report: await startReport(db, 1) }
}

test('facts carry every looked-up name with its id, and you among the officials', async () => {
  const { db } = await setup()
  expect(await getMatchFacts(db, 1)).toMatchObject({
    league: { id: 1, name: 'Piedmont' },
    venue: { id: 1, name: 'Example Park' },
    field: { id: 1, name: 'Field 3' },
    ageGroup: { id: 5, name: 'U16' },
    halfMinutes: { value: 40, own: false },
    score: { ft: { home: 2, away: 1 }, ht: null },
    officials: [
      { id: 0, name: 'Alex Sample', role: { id: 1, name: 'Center Referee' } },
      { id: 1, name: 'Jordan Example', role: { id: 2 } },
    ],
    events: [{ id: 1, code: 'UB' }],
  })
  await saveMatch(db, match({ halfMinutes: '35' }), 1)
  expect((await getMatchFacts(db, 1)).halfMinutes).toEqual({ value: 35, own: true })
})

test('a report starts once, from the best template, and keeps its copy', async () => {
  const { db, report } = await setup()
  expect(await startReport(db, 1)).toBe(report)
  expect((await getReport(db, 1))?.content.definition).toEqual(STANDARD)
  const definition = { version: 1, requires: [], sections: [] }
  await sql(db, `INSERT INTO report_templates (name, league_id, definition) VALUES ('T', 2, '${JSON.stringify(definition)}')`)
  await saveMatch(db, match({ leagueId: '2' }))
  await startReport(db, 2)
  await sql(db, `UPDATE report_templates SET definition = '${JSON.stringify(STANDARD)}'`)
  expect((await getReport(db, 2))?.content.definition).toEqual(definition)
  expect((await getReport(db, 1))?.content.definition).toEqual(STANDARD)
})

test('typed values are saved', async () => {
  const { db, report } = await setup()
  await saveReport(db, report, { comments: 'Fine' })
  expect(await getReport(db, 1)).toMatchObject({ id: report, status: 'draft', content: { values: { comments: 'Fine' } } })
})

test('the first final is 1.0; a correction needs a change and a reason', async () => {
  const { db, report } = await setup()
  expect(await finalize(db, report)).toMatchObject({ label: '1.0', reason: null, changes: [] })
  expect((await getReport(db, 1))?.status).toBe('final')
  const why = { reason: 'Wrong player', showChanges: true }
  await expect(finalize(db, report, why)).rejects.toThrow('Nothing has changed since version 1.0')
  await deleteEvent(db, 1)
  expect(await pendingChanges(db, report)).toHaveLength(1)
  expect(await withCorrections(db)).toEqual(new Set([1]))
  await expect(finalize(db, report)).rejects.toThrow('Say why this version was issued')
  await expect(finalize(db, report, { ...why, reason: '  ' })).rejects.toThrow('Say why this version was issued')
  const second = await finalize(db, report, why)
  expect(second).toMatchObject({ label: '1.1', reason: 'Wrong player', showChanges: true, changes: [{ after: null }] })
  expect(await pendingChanges(db, report)).toEqual([])
  expect(await withCorrections(db)).toEqual(new Set())
})

test('missing items block both kinds of final', async () => {
  const { db, report } = await setup()
  await saveMatch(db, match({ time: '' }), 1)
  await expect(finalize(db, report)).rejects.toThrow('Add the kickoff time')
  await saveMatch(db, match(), 1)
  await finalize(db, report)
  await saveMatch(db, match({ fieldId: '' }), 1)
  await expect(finalize(db, report, { reason: 'x', showChanges: true })).rejects.toThrow('Choose the field')
})

test('1.10 comes after 1.9, and 1.0 still reads exactly as issued', async () => {
  const { db, report } = await setup()
  const first = renderText((await finalize(db, report)).content)
  for (let i = 1; i <= 10; i++) {
    await saveReport(db, report, { comments: `Correction ${i}` })
    await finalize(db, report, { reason: `Reason ${i}`, showChanges: false })
  }
  await saveRow(db, 'leagues', { name: 'Renamed', kind: 'league' }, 1)
  await saveReferee(db, { name: 'Someone Else', email: '' })
  const versions = await listVersions(db, report)
  expect(versions.map((v) => v.label).slice(0, 3)).toEqual(['1.10', '1.9', '1.8'])
  expect(versions[0].changes).toEqual([{ item: 'Comments', before: 'Correction 9', after: 'Correction 10' }])
  expect(renderText(versions.at(-1)!.content)).toBe(first)
  expect(await pendingChanges(db, report)).toEqual([])
})

test('a stored version cannot be changed, but goes with its match', async () => {
  const { db, report } = await setup()
  await finalize(db, report)
  await expect(sql(db, "UPDATE report_versions SET reason = 'x'")).rejects.toThrow('a final report version cannot be changed')
  await sql(db, 'DELETE FROM matches')
  expect(await db.select('SELECT id FROM report_versions')).toEqual([])
})

test('what was done with a version is logged; submitting marks the report', async () => {
  const { db, report } = await setup()
  const version = await finalize(db, report)
  await logActivity(db, version.id, 'email_drafted', 'a@example.com')
  await logActivity(db, version.id, 'submitted')
  expect((await listVersions(db, report))[0].activity).toMatchObject([
    { kind: 'email_drafted', detail: 'a@example.com' },
    { kind: 'submitted', detail: null },
  ])
  expect((await getReport(db, 1))?.status).toBe('submitted')
  await saveReport(db, report, { comments: 'More' })
  await finalize(db, report, { reason: 'More', showChanges: true })
  expect((await getReport(db, 1))?.status).toBe('final')
})

test('the referee starts out unknown', async () => {
  expect(await getReferee(createTestDb())).toEqual({ name: '', email: '' })
})
