import { TAXONOMIES } from './definitions'
import { type Row, validate } from './validate'

const existing: Row[] = [{ id: 1, name: 'U12', half_minutes: 30, archived: 0 }]

test.each([
  ['blank name', { name: '   ', half_minutes: '30' }, { name: 'Required' }],
  ['same name, other case and spaces', { name: 'u12 ', half_minutes: '30' }, { name: 'Already in this list' }],
  ['letters in a number', { name: 'U10', half_minutes: 'abc' }, { half_minutes: 'Enter a whole number from 5 to 60' }],
  ['decimal', { name: 'U10', half_minutes: '32.5' }, { half_minutes: 'Enter a whole number from 5 to 60' }],
  ['out of range', { name: 'U10', half_minutes: '90' }, { half_minutes: 'Enter a whole number from 5 to 60' }],
])('%s is refused', (_, raw, errors) =>
  expect(validate(TAXONOMIES.age_groups, raw, existing)).toEqual({ ok: false, errors }),
)

test('trims, converts, and lets a row keep its own name', () =>
  expect(validate(TAXONOMIES.age_groups, { name: ' U12 ', half_minutes: '35' }, existing, 1)).toEqual({
    ok: true,
    values: { name: 'U12', half_minutes: 35, sort_order: null },
  }))

test('season dates must be real and in order', () => {
  const season = (starts_on: string, ends_on: string) =>
    validate(TAXONOMIES.seasons, { name: 'S', starts_on, ends_on }, [])
  expect(season('2026-02-30', '2026-06-01')).toMatchObject({ errors: { starts_on: 'Enter a valid date' } })
  expect(season('2026-08-01', '2026-06-01')).toMatchObject({ errors: { ends_on: 'End date is before the start date' } })
})

test('a card code may repeat for another card or edition, but not for the same ones', () => {
  const ub: Row = { id: 1, code: 'UB', card: 'yellow', edition: '', archived: 0 }
  const code = (raw: object) => validate(TAXONOMIES.misconduct_codes, { label: 'x', ...raw }, [ub])
  expect(code({ code: 'ub', card: 'yellow' })).toEqual({ ok: false, errors: { code: 'Already in this list' } })
  expect(code({ code: 'UB', card: 'yellow', edition: '2026' })).toMatchObject({ ok: true })
  expect(code({ code: 'UB', card: 'red' })).toMatchObject({ ok: true, values: { edition: '', is_second_caution: 0 } })
})

test('report addresses: several are fine, a bad one is refused', () => {
  const check = (report_email: string) => validate(TAXONOMIES.leagues, { name: 'L', kind: 'league', report_email }, [])
  const ok = check(' a@example.com ,b@example.org')
  expect(ok.ok && ok.values.report_email).toBe('a@example.com, b@example.org')
  expect(check('a@example.com, nope')).toEqual({ ok: false, errors: { report_email: 'Not an email address: nope' } })
})
