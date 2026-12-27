import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { type MatchFilter, NO_FILTER } from '@/domain/filters'

type FilterStore = {
  filter: MatchFilter
  change: (part: Partial<MatchFilter>) => void
  clear: () => void
}

/** Keeps only the parts this version of the app knows. */
const readFilter = (stored: unknown): MatchFilter => {
  const from = (stored as { filter?: Partial<MatchFilter> } | undefined)?.filter ?? {}
  return Object.fromEntries(
    Object.entries(NO_FILTER).map(([key, none]) => [key, from[key as keyof MatchFilter] ?? none]),
  ) as MatchFilter
}

/** One filter for the whole app, remembered between launches. */
export const useFilter = create<FilterStore>()(
  persist(
    (set) => ({
      filter: NO_FILTER,
      change: (part) => set(({ filter }) => ({ filter: { ...filter, ...part } })),
      clear: () => set({ filter: NO_FILTER }),
    }),
    {
      name: 'match-filter',
      partialize: ({ filter }) => ({ filter }),
      merge: (stored, current) => ({ ...current, filter: readFilter(stored) }),
    },
  ),
)
