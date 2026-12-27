import type { Version } from '@/db/reportVersions'
import { sampleContent } from '@/test/report'
import { reportEmail } from './email'
import type { MatchFacts } from './facts'

const version = (facts: Partial<MatchFacts> = {}, over: Partial<Version> = {}): Version => ({
  id: 1, label: '1.0', finalisedAt: 0, reason: null, showChanges: true, content: sampleContent(facts), changes: [], activity: [], ...over,
})

test('the first version', () => {
  expect(reportEmail(version())).toEqual({
    subject: 'Match Report: Lakeside United vs. Ridgeview FC, September 12, 2026 (game 20418)',
    body: `Hello,

Attached is my match report for Lakeside United vs. Ridgeview FC, played September 12, 2026 (Piedmont Youth League, U16 Boys, game 20418).

Alex Sample
Centre Referee
`,
  })
})

test('a corrected version says so, with the reason', () => {
  const { subject, body } = reportEmail(version({}, { label: '1.10', reason: 'I recorded the wrong code on the card.' }))
  expect(subject).toMatch(/^Corrected Match Report: Lakeside United/)
  expect(body).toContain(
    'This is version 1.10 and replaces version 1.9. Reason: I recorded the wrong code on the card.\n',
  )
})

test('no player is named, and what is unknown is left out', () => {
  const { subject, body } = reportEmail(version({ gameNumber: null, league: null, ageGroup: null, status: 'cancelled' }))
  expect(subject).toBe('Match Report: Lakeside United vs. Ridgeview FC, September 12, 2026')
  expect(body).toContain('scheduled for September 12, 2026.\n')
  for (const player of ['Pretend', 'Notreal', 'Fictional']) expect(subject + body).not.toContain(player)
})
