import { render, screen } from '@testing-library/react'
import { createTestDb } from '@/db/testDb'
import { DbGate } from './DbGate'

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
