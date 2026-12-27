import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from './App'

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )

test('sidebar lists the six sections in order', () => {
  at('/')
  const links = within(screen.getByRole('navigation')).getAllByRole('link')
  expect(links.map((l) => l.textContent)).toEqual([
    'Dashboard',
    'Matches & Reports',
    'Finances & Taxes',
    'Pitch Analytics & Heatmaps',
    'Integrations / Import',
    'Settings',
  ])
})

test.each([
  ['/', 'Dashboard'],
  ['/matches', 'Matches & Reports'],
  ['/finances', 'Finances & Taxes'],
  ['/pitch', 'Pitch Analytics & Heatmaps'],
  ['/integrations', 'Integrations / Import'],
  ['/settings', 'Settings'],
])('%s shows its heading and marks its link current', (path, label) => {
  at(path)
  expect(screen.getByRole('heading', { level: 1, name: label })).toBeInTheDocument()
  expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent(label)
})

test('an unknown address goes to the dashboard', () => {
  at('/nope')
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
})
