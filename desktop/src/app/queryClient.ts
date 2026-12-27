import { QueryClient } from '@tanstack/react-query'

// The data is on this computer. The defaults would pause every read and save
// while offline, and retry local errors that will not fix themselves.
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { networkMode: 'always', retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
      mutations: { networkMode: 'always', retry: false },
    },
  })
