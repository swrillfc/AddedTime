import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { useDb } from '@/app/DbGate'
import type { Db } from '@/db/types'
import { today } from '@/domain/registrations'

/** Read again after every change, as everything from the database is. */
export function useMoney<T>(key: (string | number)[], read: (db: Db) => Promise<T>) {
  const db = useDb()
  return useQuery({ queryKey: ['money', ...key], queryFn: () => read(db) })
}

export const thisYear = () => Number(today().slice(0, 4))

/** The year in the address, so it stays while you move between the tabs. */
export function useYear(): [number, (year: number) => void] {
  const [params, setParams] = useSearchParams()
  return [Number(params.get('year')) || thisYear(), (year) => setParams({ year: String(year) }, { replace: true })]
}
