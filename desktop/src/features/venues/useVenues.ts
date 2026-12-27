import { useQuery } from '@tanstack/react-query'
import { useDb } from '@/app/DbGate'
import { listVenues } from '@/db/venues'

export function useVenues(includeArchived = false) {
  const db = useDb()
  return useQuery({ queryKey: ['venues', includeArchived], queryFn: () => listVenues(db, { includeArchived }) })
}
