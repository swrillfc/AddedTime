import { alreadyThere, matchesDuring, type MatchTime } from './workout'

const MIN = 60_000
const at = (h: number, m = 0) => Date.UTC(2026, 8, 12, h, m)
const match = (id: number, kickoffAt: number | null, over: Partial<MatchTime> = {}): MatchTime => ({
  id,
  kickoffAt,
  halfMinutes: 45,
  ...over,
})
const during = (from: number, to: number, ...matches: MatchTime[]) =>
  matchesDuring({ startedAt: from, endedAt: to }, matches)

test('a recording belongs to the match it ran through', () => {
  expect(during(at(14, -10), at(15, 50), match(1, at(14)), match(2, at(16)))).toEqual([1])
})
test('one half on its own still counts, a few minutes of the next match do not', () => {
  expect(during(at(14), at(14, 46), match(1, at(14)))).toEqual([1])
  expect(during(at(14), at(16, 15), match(1, at(14)), match(2, at(16)))).toEqual([1])
})
test('a watch left on all day covers every match', () => {
  expect(
    during(
      at(8),
      at(13),
      match(1, at(8, 30), { halfMinutes: 30 }),
      match(2, at(10), { halfMinutes: 30 }),
      match(3, at(18)),
    ),
  ).toEqual([1, 2])
})
test('without a kickoff time there is nothing to go on', () => {
  expect(during(at(14), at(16), match(1, null))).toEqual([])
})
test('the same activity saved twice, or in two formats, is recognised', () => {
  const saved = [{ startedAt: at(14), endedAt: at(16) }]
  expect(alreadyThere({ startedAt: at(14) + 3000, endedAt: at(16) - 20_000 }, saved)).toBe(true)
  expect(alreadyThere({ startedAt: at(14), endedAt: at(14) + 46 * MIN }, saved)).toBe(false)
})
