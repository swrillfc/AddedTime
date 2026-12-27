import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useDb } from '@/app/DbGate'
import { useFilter } from '@/app/filterStore'
import { getMatch, listMatches, matchContents, matchContext } from '@/db/matches'
import { listOfficials } from '@/db/officials'
import { withCorrections } from '@/db/reportVersions'

/** The matches that fit the filter bar. */
export function useMatches() {
  const db = useDb()
  const filter = useFilter((s) => s.filter)
  return useQuery({
    queryKey: ['matches', 'list', filter],
    queryFn: () => listMatches(db, filter),
    placeholderData: keepPreviousData, // no blink while typing a search
  })
}

/** Matches changed since their report was last issued. */
export function useWithCorrections() {
  const db = useDb()
  return useQuery({ queryKey: ['matches', 'corrections'], queryFn: () => withCorrections(db) })
}

export function useMatch(id: number) {
  const db = useDb()
  return useQuery({ queryKey: ['match', id], queryFn: () => getMatch(db, id) })
}

export function useMatchContext(id: number) {
  const db = useDb()
  return useQuery({ queryKey: ['match', id, 'context'], queryFn: () => matchContext(db, id) })
}

export function useMatchContents(id: number) {
  const db = useDb()
  return useQuery({ queryKey: ['match', id, 'contents'], queryFn: () => matchContents(db, id) })
}

export function useOfficials() {
  const db = useDb()
  return useQuery({ queryKey: ['officials'], queryFn: () => listOfficials(db) })
}
