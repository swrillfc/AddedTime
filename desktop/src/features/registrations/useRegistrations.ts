import { useQuery } from '@tanstack/react-query'
import { useDb } from '@/app/DbGate'
import { listRegistrations, listRequirements } from '@/db/registrations'

export function useRegistrations() {
  const db = useDb()
  return useQuery({ queryKey: ['registrations'], queryFn: () => listRegistrations(db) })
}

export function useRequirements() {
  const db = useDb()
  return useQuery({ queryKey: ['requirements'], queryFn: () => listRequirements(db) })
}
