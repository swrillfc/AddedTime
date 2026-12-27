import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Version } from '@/db/reportVersions'
import type { MatchFacts } from '@/domain/reports/facts'
import { reportFileName } from '@/domain/reports/pdf'
import { sampleContent, sampleFacts, testEvent } from '@/test/report'
import { makePdf } from './makePdf'

const version = (facts: Partial<MatchFacts> = {}, over: Partial<Version> = {}): Version => ({
  id: 1,
  label: '1.0',
  finalisedAt: Date.parse('2026-09-12T20:45:00Z'),
  reason: null,
  showChanges: true,
  content: sampleContent(facts),
  changes: [],
  activity: [],
  ...over,
})
const corrected = (over: Partial<Version> = {}) =>
  version(
    {},
    {
      label: '1.1',
      reason: 'I recorded the wrong code on the card.',
      changes: [{ item: 'Caution, Lakeside United #4', before: 'D: Delaying', after: 'FRD: Distance' }],
      ...over,
    },
  )

/** The text of each page, spaces tidied. */
async function pages(v: Version): Promise<string[]> {
  const pdf = await getDocument({ data: new Uint8Array(await makePdf(v)), verbosity: 0 }).promise
  return Promise.all(
    Array.from({ length: pdf.numPages }, async (_, i) => {
      const { items } = await (await pdf.getPage(i + 1)).getTextContent()
      return items.map((item) => ('str' in item ? item.str : '')).join(' ').replace(/\s+/g, ' ')
    }),
  )
}

test('an ordinary match fits on one page, with everything in it', async () => {
  const [page, ...more] = await pages(version())
  expect(more).toEqual([])
  for (const text of [
    'Match Report', 'Final, version 1.0', 'Piedmont Youth League, U16 Boys, game 20418',
    'Lakeside United', '2 : 1', 'Ridgeview FC', 'Half time 1 : 0', 'September 12, 2026', '2:30 PM',
    'Alex Sample', 'Jordan Example', 'casey@example.com', '#14 Riley Madeup', '40+2', 'UB: Unsporting behaviour',
    '2CT: Second caution in the same match', 'Send-off report: Ridgeview FC #7 Morgan Pretend, minute 67',
    'The player threw the ball down and shouted.', 'None reported.', 'Both teams checked in on time.',
    'Prepared by Alex Sample (Centre Referee), September 12, 2026. Version 1.0', 'Page 1 of 1',
  ]) expect(page).toContain(text)
  expect(page).not.toContain('Replaces')
})

test('a corrected version says what it replaces and what changed', async () => {
  const page = (await pages(corrected())).join(' ')
  for (const text of ['Final, version 1.1', 'Replaces version 1.0', 'Changes in version 1.1', 'FRD: Distance', 'Reason: I recorded the wrong code'])
    expect(page).toContain(text)
  // Above its table, so it never ends up alone on a page.
  expect(page.indexOf('Reason: I recorded')).toBeLessThan(page.lastIndexOf('FRD: Distance'))
  const quiet = (await pages(corrected({ showChanges: false }))).join(' ')
  expect(quiet).toContain('Replaces version 1.0')
  expect(quiet).not.toContain('Changes in version')
})

test('names with accents survive', async () => {
  const events = [testEvent({ id: 1, person_name: 'José Muñoz' }), testEvent({ id: 2, person_name: 'Łukasz Żółć' })]
  const [page] = await pages(version({ events }))
  expect(page).toContain('José Muñoz')
  expect(page).toContain('Łukasz Żółć')
})

test('a long narrative flows onto more pages, each with a footer', async () => {
  const red = { ...sampleFacts().events[5], narrative: `${'A sentence about it. '.repeat(400)}The end.` }
  const all = await pages(version({ events: [red] }))
  expect(all.length).toBeGreaterThan(1)
  expect(all.join(' ')).toContain('The end.')
  all.forEach((page, i) => expect(page).toContain(`Page ${i + 1} of ${all.length}`))
})

test('the file name is safe whatever the teams are called', () => {
  expect(reportFileName(version())).toBe('Match Report 2026-09-12 Lakeside United vs Ridgeview FC v1.0.pdf')
  expect(reportFileName(version({ home: '../../etc/A:B', away: '.hidden\\C\n' }))).toBe(
    'Match Report 2026-09-12 etc-A-B vs hidden-C v1.0.pdf',
  )
  expect(reportFileName(version({ home: 'x'.repeat(300), away: 'é'.repeat(300) })).length).toBeLessThan(130)
})
