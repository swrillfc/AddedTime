import { sampleContent, sampleFacts, testEvent } from '@/test/report'
import { pickTemplate, readDefinition, type Requirement, STANDARD } from './definition'
import type { MatchFacts } from './facts'
import { missingItems } from './missing'
import { renderText } from './render'

const template = (id: number, league_id: number | null, age_group_id: number | null) => ({ id, league_id, age_group_id })

test('the most specific template wins', () => {
  const [any, age, league, both] = [template(1, null, null), template(2, null, 5), template(3, 1, null), template(4, 1, 5)]
  const all = [any, age, league, both, template(5, 2, 5), template(6, 1, 6)]
  const match = { leagueId: 1, ageGroupId: 5 }
  expect(pickTemplate(all, match)).toBe(both)
  expect(pickTemplate([any, age, league], match)).toBe(league)
  expect(pickTemplate([any, age], match)).toBe(age)
  expect(pickTemplate([any], match)).toBe(any)
  expect(pickTemplate([template(5, 2, null)], match)).toBeNull()
  expect(pickTemplate(all, { leagueId: null, ageGroupId: null })).toBe(any)
})

test('a stored definition is read with care', () => {
  const field = { id: 'a', label: 'A', kind: 'text', required: false }
  const stored = {
    version: 1,
    requires: ['kickoff', 'from_the_future'],
    sections: [{ id: 's', title: 'S', fields: [field, { ...field, id: 'b', kind: 'hologram' }] }],
  }
  expect(readDefinition(JSON.stringify(stored))).toEqual({
    version: 1,
    requires: ['kickoff'],
    sections: [{ id: 's', title: 'S', fields: [field] }],
  })
  expect(readDefinition('{}')).toEqual({ version: 1, requires: [], sections: [] })
})

const texts = (requires: Requirement[], facts: Partial<MatchFacts>) =>
  missingItems({ definition: { version: 1, requires, sections: [] }, facts: sampleFacts(facts), values: {} }).map((m) => m.text)
const yellow = testEvent({ id: 2, person_name: null })

test.each<[Requirement, Partial<MatchFacts>, string[]]>([
  ['kickoff', { kickoffAt: null }, ['Add the kickoff time']],
  ['venue', { venue: null, field: null }, ['Choose the field']],
  ['half_time_score', { score: { ...sampleFacts().score, ht: null } }, ['Add the half time score']],
  ['final_score', { score: { ...sampleFacts().score, ft: null } }, ['Add the full time score']],
  ['full_crew', { officials: sampleFacts().officials.slice(0, 2) }, ['Name all three officials']],
  ['crew_emails', { officials: sampleFacts().officials.map((o) => ({ ...o, email: null })) }, ['Add an email for Jordan Example', 'Add an email for Casey Placeholder']],
  ['weather', { weather: null }, ['Add the weather']],
  ['player_names_on_cards', { events: [yellow] }, ['Yellow card for Ridgeview FC #7 needs a name']],
  ['yellow_card_narratives', { events: [yellow] }, ['Yellow card for Ridgeview FC #7 needs a narrative']],
  ['red_card_narratives', { events: [{ ...yellow, card: 'red' }] }, ['Red card for Ridgeview FC #7 needs a narrative']],
  ['injury_narratives', { events: [{ ...yellow, type: 'injury', card: null }] }, ['Injury for Ridgeview FC #7 needs a narrative']],
])('requirement %s', (requirement, unmet, expected) => {
  expect(texts([requirement], unmet)).toEqual(expected)
  const events = sampleFacts().events.map((e) => ({ ...e, narrative: 'Explained' }))
  expect(texts([requirement], { events })).toEqual([])
})

test('a match that was not played needs no score', () => {
  const score = { ht: null, ft: null, et: null, pk: null }
  for (const status of ['cancelled', 'postponed', 'forfeit'] as const)
    expect(texts(['final_score', 'half_time_score'], { status, score })).toEqual([])
  expect(texts(['final_score'], { status: 'abandoned', score })).toEqual(['Add the full time score'])
})

test('your name and the required fields are asked for, with the event to fix', () => {
  const [me, ...others] = sampleFacts().officials
  expect(texts([], { officials: [{ ...me, name: '' }, ...others] })).toEqual(['Add your name'])
  const content = sampleContent({ events: [{ ...yellow, card: 'red', person_name: 'X' }] })
  expect(missingItems(content)).toEqual([
    { where: 'events', eventId: 2, text: 'Red card for Ridgeview FC #7 needs a narrative' },
  ])
  const definition = {
    ...STANDARD,
    requires: [],
    sections: [
      {
        id: 's',
        title: 'S',
        fields: [
          { id: 'a', label: 'Pitch marked', kind: 'yes_no' as const, required: true },
          { id: 'b', label: 'Attendance', kind: 'number' as const, required: false },
        ],
      },
    ],
  }
  const missing = (values: Record<string, string>) => missingItems({ ...content, definition, values }).map((m) => m.text)
  expect(missing({ b: 'many' })).toEqual(['Fill in “Pitch marked”', '“Attendance” must be a number'])
  expect(missing({ a: 'yes', b: '120' })).toEqual([])
})

test('the whole report as text', () => {
  expect(
    renderText(
      sampleContent({
        status: 'abandoned',
        stoppageReason: 'Lightning',
        stoppedMinute: 75,
        events: [
          ...sampleFacts().events.slice(0, 3),
          testEvent({ ...sampleFacts().events[4], narrative: 'Shouted at the assistant.' }),
          ...sampleFacts().events.slice(5),
        ],
      }),
    ),
  ).toBe(`Match Report
Piedmont Youth League, U16 Boys, game 20418

Lakeside United 2 : 1 Ridgeview FC
Half time 1 : 0

Date: September 12, 2026
Kickoff: 2:30 PM
Venue: Example Park, Field 3
Surface: Grass
Status: Abandoned, minute 75
Reason: Lightning
Length: Two 40 minute halves
Weather: Clear, 81°F
Field: Good, slightly firm

Officials
Centre Referee, Alex Sample, alex@example.com
Assistant Referee 1, Jordan Example, jordan@example.com
Assistant Referee 2, Casey Placeholder, casey@example.com

Goals
23, Lakeside United, #9 Sam Fictional, Open play
74, Lakeside United, #14 Riley Madeup, Free kick

Cautions and send-offs
38, Ridgeview FC, #7 Morgan Pretend, Yellow, UB: Unsporting behaviour
40+2, Lakeside United, #4 Taylor Notreal, Yellow, D: Delaying the restart of play
67, Ridgeview FC, #7 Morgan Pretend, Yellow, DT: Dissent by word or action
67, Ridgeview FC, #7 Morgan Pretend, Red, 2CT: Second caution in the same match
Caution, Ridgeview FC #7, minute 67: Shouted at the assistant.

Send-off report: Ridgeview FC #7 Morgan Pretend, minute 67
The player threw the ball down and shouted. The player left without further incident.

Injuries and incidents
None reported.

Comments
Both teams checked in on time.
`)
})

test('empty parts say None or are left out', () => {
  const text = renderText(sampleContent({ events: [], officials: [], weather: null, temperatureF: null }, {}))
  expect(text).toContain('Officials\nNone\n')
  expect(text).toContain('Cautions and send-offs\nNone\n')
  expect(text).not.toContain('Goals')
  expect(text).not.toContain('Weather')
  expect(text).not.toContain('Comments')
})

test('extra time and penalties', () => {
  const pair = (home: number, away: number) => ({ home, away })
  const text = renderText(sampleContent({ score: { ht: pair(0, 0), ft: pair(1, 1), et: pair(2, 2), pk: pair(4, 3) } }))
  expect(text).toContain('Lakeside United 2 : 2 Ridgeview FC\nHalf time 0 : 0, full time 1 : 1, penalties 4 : 3\n')
})
