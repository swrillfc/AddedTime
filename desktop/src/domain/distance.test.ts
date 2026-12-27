import { milesOf, validateHome } from './distance'

test('metres become miles to a tenth', () => {
  expect(milesOf(65178)).toBe('40.5')
  expect(milesOf(1609.344)).toBe('1')
})

test('home needs a place the service can start from', () => {
  expect(validateHome({ address: ' 1 Main St ', location: '35.47, -81.25' })).toEqual({
    ok: true,
    values: { address: '1 Main St', place: { lat: 35.47, lng: -81.25 } },
  })
  expect(validateHome({ address: '', location: 'home' })).toMatchObject({
    ok: false,
    errors: { location: expect.stringContaining('Paste') },
  })
  expect(validateHome({ address: '1 Main St', location: '' })).toMatchObject({ ok: false })
  expect(validateHome({ address: '', location: '' })).toEqual({ ok: true, values: null })
})
