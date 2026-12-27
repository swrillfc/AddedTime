import { addMonths, dueIn, emptyRegistration, nextTerm, validateRegistration } from './registrations'

test('a renewal keeps the end of the month', () => {
  expect(addMonths('2026-12-31', 12)).toBe('2027-12-31')
  expect(addMonths('2027-02-28', 12)).toBe('2028-02-29')
  expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
  expect(addMonths('2026-06-15', 24)).toBe('2028-06-15')
  expect(addMonths('2028-02-29', 12)).toBe('2029-02-28')
})

test('due from 60 days before, or once renewal opens, until renewed', () => {
  const on = (expires_on: string | null, renew_from: string | null = null) => dueIn({ expires_on, renew_from }, '2026-12-27')
  expect(on('2027-02-25')).toEqual({ days: 60, words: 'expires in 60 days', soon: false })
  expect(on('2027-02-26')).toBeNull()
  expect(on('2027-07-31', '2026-12-01')).toEqual({ days: 216, words: 'can be renewed now', soon: false })
  expect(on('2027-01-26')).toEqual({ days: 30, words: 'expires in 30 days', soon: true })
  expect(on('2026-12-28')?.words).toBe('expires tomorrow')
  expect(on('2026-12-27')?.words).toBe('expires today')
  expect(on('2026-12-26')).toEqual({ days: -1, words: 'expired yesterday', soon: true })
  expect(on('2026-12-01')?.words).toBe('expired 26 days ago')
  expect(on(null)).toBeNull()
})

test('the next period follows the last one', () => {
  const now = { ...emptyRegistration(), member_no: '123', grade: 'Regional', startsOn: '2026-01-01', expiresOn: '2026-12-31', renewFrom: '2026-11-01', termMonths: '12', fee: '95.00' }
  expect(nextTerm(now)).toEqual({ ...now, startsOn: '2027-01-01', expiresOn: '2027-12-31', renewFrom: '2027-11-01' })
  // No fixed length: the new dates are left to fill in.
  expect(nextTerm({ ...now, termMonths: '' })).toMatchObject({ startsOn: '2027-01-01', expiresOn: '', renewFrom: '' })
})

test('what has to be fixed before saving', () => {
  const draft = { ...emptyRegistration(), name: 'Nisoa ', startsOn: '2027-01-01', expiresOn: '2026-12-31', fee: '12.345', termMonths: '0', website: 'javascript:alert(1)' }
  const result = validateRegistration(draft, [{ id: 4, name: 'NISOA', archived: 1 }])
  expect(!result.ok && result.errors).toEqual({
    name: 'Already in this list (archived)',
    expiresOn: 'Before the start date',
    fee: 'Enter an amount, such as 45.00',
    termMonths: 'Enter months from 1 to 120',
    website: 'Enter an address such as https://example.org',
  })
  const good = validateRegistration({ ...emptyRegistration(), name: 'NISOA', fee: '$1,095.5', website: 'example.org/renew' }, [])
  expect(good.ok && good.values).toMatchObject({ name: 'NISOA', fee_cents: 109550, website: 'https://example.org/renew', expires_on: null, term_months: 12 })
})
