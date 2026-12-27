import { QueryClientProvider } from '@tanstack/react-query'
import { render as renderBare, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createTestDb } from '@/db/testDb'
import { mockBackend, status } from '@/test/backend'
import { DbGate } from './DbGate'
import { createQueryClient } from './queryClient'

const render = (ui: ReactNode) =>
  renderBare(<QueryClientProvider client={createQueryClient()}>{ui}</QueryClientProvider>)

test('shows the reason when the database cannot open', async () => {
  render(
    <DbGate open={() => Promise.reject(new Error('disk is full'))}>
      <p>app</p>
    </DbGate>,
  )
  expect(await screen.findByRole('alert')).toHaveTextContent('disk is full')
  expect(screen.queryByText('app')).toBeNull()
})

test('shows the app once open', async () => {
  render(
    <DbGate open={async () => createTestDb()}>
      <p>app</p>
    </DbGate>,
  )
  expect(await screen.findByText('app')).toBeInTheDocument()
})

test('the error screen offers a way back', async () => {
  mockBackend(status({ undo: { replacedAt: 1, matches: 57 } }))
  render(<DbGate open={() => Promise.reject(new Error('file is not a database'))}>app</DbGate>)
  expect(await screen.findByRole('button', { name: 'Import a backup' })).toBeEnabled()
  expect(await screen.findByRole('button', { name: 'Undo import' })).toBeEnabled()
})
