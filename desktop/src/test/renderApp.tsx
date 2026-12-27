import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from '@/app/App'
import { DbGate } from '@/app/DbGate'
import { createQueryClient } from '@/app/queryClient'
import { createTestDb } from '@/db/testDb'
import type { Db } from '@/db/types'

/** The whole app at an address, on a fresh database unless one is given. */
export function renderApp(path: string, db: Db = createTestDb()) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <DbGate open={async () => db}>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </DbGate>
    </QueryClientProvider>,
  )
}
