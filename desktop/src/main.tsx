import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import { AppRoutes } from './app/App'
import { DbGate } from './app/DbGate'
import { createQueryClient } from './app/queryClient'
import { startTheme } from './app/theme'
import './index.css'

startTheme()

// Hash routing, because the packaged app has no server to answer deep links.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <DbGate>
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </DbGate>
    </QueryClientProvider>
  </StrictMode>,
)
