import { formatDate, formatDateLong, formatTime, toInstant, toLocal } from './time'

test.each([
  ['2026-09-12', '14:30', 'America/New_York', '2026-09-12T18:30:00Z'],
  ['2026-12-12', '14:30', 'America/New_York', '2026-12-12T19:30:00Z'],
  ['2026-11-01', '09:00', 'America/New_York', '2026-11-01T14:00:00Z'], // the day clocks go back
  ['2026-03-08', '09:00', 'America/New_York', '2026-03-08T13:00:00Z'], // the day they go forward
  ['2026-07-04', '08:00', 'America/Phoenix', '2026-07-04T15:00:00Z'],
  ['2026-09-12', '00:00', 'America/New_York', '2026-09-12T04:00:00Z'],
])('%s %s in %s', (date, time, zone, iso) => {
  expect(toInstant(date, time, zone)).toBe(Date.parse(iso))
  expect(toLocal(Date.parse(iso), zone)).toEqual({ date, time })
})

test('dates and times read the way they were typed', () => {
  expect(formatDate('2026-09-12')).toBe('09/12/2026')
  expect(formatDateLong('2026-09-02')).toBe('September 2, 2026')
  expect(formatTime(Date.parse('2026-09-12T18:30:00Z'), 'America/New_York')).toBe('2:30 PM')
})
