import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'
import { startTheme } from './theme'

const user = userEvent.setup()
const isDark = () => document.documentElement.classList.contains('dark')

/** A Mac whose own setting can be switched. */
function mac(dark: boolean) {
  const query = Object.assign(new EventTarget(), { matches: dark })
  vi.stubGlobal('matchMedia', () => query)
  return (now: boolean) => {
    query.matches = now
    query.dispatchEvent(new Event('change'))
  }
}
afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

test('dark until something else is chosen, and the choice is remembered', async () => {
  const { called } = mockBackend(undefined, { 'plugin:window|set_theme': () => null })
  mac(false)
  startTheme()
  expect(isDark()).toBe(true)
  renderApp('/settings/appearance')
  expect(await screen.findByRole('radio', { name: /Dark/ })).toBeChecked()
  await user.click(screen.getByRole('radio', { name: /Light/ }))
  expect(isDark()).toBe(false)
  await waitFor(() => expect(called('plugin:window|set_theme').at(-1)!.args.value).toBe('light'))
  startTheme()
  expect(isDark()).toBe(false)
})

test('Auto follows the Mac, and stops when another is chosen', async () => {
  const { called } = mockBackend(undefined, { 'plugin:window|set_theme': () => null })
  const setMac = mac(false)
  startTheme()
  renderApp('/settings/appearance')
  await user.click(await screen.findByRole('radio', { name: /Auto/ }))
  expect(isDark()).toBe(false)
  await waitFor(() => expect(called('plugin:window|set_theme').at(-1)!.args.value).toBeNull())
  setMac(true)
  expect(isDark()).toBe(true)
  await user.click(screen.getByRole('radio', { name: /Light/ }))
  setMac(true)
  expect(isDark()).toBe(false)
})
