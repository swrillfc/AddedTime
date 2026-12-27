import { screen, within } from '@testing-library/react'
import { renderApp } from '@/test/renderApp'

test('sidebar lists the sections in order', async () => {
  renderApp('/')
  const links = within(await screen.findByRole('navigation', { name: 'Sections' })).getAllByRole('link')
  expect(links.map((l) => l.textContent)).toEqual([
    'Dashboard',
    'Matches & Reports',
    'Registrations',
    'Finances & Taxes',
    'Insights',
    'Pitch Analytics & Heatmaps',
    'Integrations / Import',
    'Settings',
  ])
})

test.each([
  ['/', 'Dashboard'],
  ['/matches', 'Matches & Reports'],
  ['/registrations', 'Registrations'],
  ['/finances', 'Finances & Taxes'],
  ['/pitch', 'Pitch Analytics & Heatmaps'],
  ['/integrations', 'Integrations / Import'],
  ['/settings', 'Settings'],
])('%s shows its heading and marks its link current', async (path, label) => {
  renderApp(path)
  expect(await screen.findByRole('heading', { level: 1, name: label })).toBeInTheDocument()
  expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent(label)
})

test('an unknown address goes to the dashboard', async () => {
  renderApp('/nope')
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
})
