import { emptyEvent, type EventDraft } from '@/domain/matches/events'
import { emptyMatch } from '@/domain/matches/match'
import { deleteEvent, listEvents, saveEvent } from './events'
import { saveMatch } from './matches'
import { createTestDb } from './testDb'

const card = (over: Partial<EventDraft> = {}): EventDraft => ({
  ...emptyEvent('card'),
  period: '1H',
  minute: '38',
  side: 'home',
  personNumber: '7',
  card: 'yellow',
  codeId: '1',
  ...over,
})

async function setup() {
  const real = createTestDb()
  const batch = vi.fn(real.batch)
  const db = { ...real, batch }
  await saveMatch(db, { ...emptyMatch('2026-09-12', 'America/New_York'), myRoleId: '1', home: 'A', away: 'B' })
  await db.batch([{ sql: 'UPDATE matches SET updated_at = 0', params: [] }])
  batch.mockClear()
  return db
}

test('an event is saved, read back with its code, edited and deleted, and touches the match', async () => {
  const db = await setup()
  const updated = async () => (await db.select<{ t: number }>('SELECT updated_at AS t FROM matches'))[0].t
  expect((await saveEvent(db, 1, card({ minute: '45+2' }))).ok).toBe(true)
  expect(await updated()).toBeGreaterThan(0)
  const [saved] = await listEvents(db, 1)
  expect(saved).toMatchObject({ minute: 45, added_minute: 2, code: 'UB', codeLabel: 'Unsporting behaviour', person_number: '7' })
  await saveEvent(db, 1, card({ personNumber: '07' }), saved.id)
  expect((await listEvents(db, 1)).map((e) => [e.id, e.person_number])).toEqual([[saved.id, '07']])
  await db.batch([{ sql: 'UPDATE matches SET updated_at = 0', params: [] }])
  await deleteEvent(db, saved.id)
  expect(await listEvents(db, 1)).toEqual([])
  expect(await updated()).toBeGreaterThan(0)
})

test('a second caution writes both cards at once, the red linked to the first yellow', async () => {
  const db = await setup()
  await saveEvent(db, 1, card())
  const [first] = await listEvents(db, 1)
  db.batch.mockClear()
  await saveEvent(db, 1, card({ minute: '67', period: '2H', codeId: '2', narrative: 'Dissent' }), undefined, {
    secondCautionOf: first.id,
    sendOffNarrative: 'Left without trouble.',
  })
  expect(db.batch).toHaveBeenCalledTimes(1)
  const [, second, red] = await listEvents(db, 1)
  expect(second).toMatchObject({ card: 'yellow', code: 'DT', first_caution_id: null, narrative: 'Dissent' })
  expect(red).toMatchObject({
    card: 'red',
    code: '2CT',
    minute: 67,
    person_number: '7',
    first_caution_id: first.id,
    narrative: 'Left without trouble.',
  })
  // The red stands on its own if the first yellow was a mistake.
  await deleteEvent(db, first.id)
  expect((await listEvents(db, 1)).map((e) => [e.card, e.first_caution_id])).toEqual([
    ['yellow', null],
    ['red', null],
  ])
})

test('a code of the wrong colour is refused', async () => {
  const db = await setup()
  expect(await saveEvent(db, 1, card({ codeId: '6' }))).toEqual({
    ok: false,
    errors: { codeId: 'Choose a reason for a yellow card' },
  })
})

test('entered out of order, the red card still belongs to the later caution', async () => {
  const db = await setup()
  await saveEvent(db, 1, card({ minute: '67', period: '2H' }))
  const [later] = await listEvents(db, 1)
  await saveEvent(db, 1, card(), undefined, { secondCautionOf: later.id })
  const [earlier, second, red] = await listEvents(db, 1)
  expect([earlier.minute, second.minute]).toEqual([38, 67])
  expect(red).toMatchObject({ card: 'red', minute: 67, period: '2H', first_caution_id: earlier.id })
})
