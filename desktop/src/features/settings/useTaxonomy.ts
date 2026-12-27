import { useQuery } from '@tanstack/react-query'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { deleteRow, listRows, saveRow, setArchived } from '@/db/taxonomies'
import type { TaxonomyKey } from '@/domain/taxonomies/definitions'

export function useTaxonomy(key: TaxonomyKey, includeArchived = false) {
  const db = useDb()
  return {
    rows: useQuery({
      queryKey: ['taxonomy', key, includeArchived],
      queryFn: () => listRows(db, key, { includeArchived }),
    }),
    save: useWrite(({ raw, id }: { raw: Record<string, unknown>; id?: number }) => saveRow(db, key, raw, id)),
    setArchived: useWrite(({ id, archived }: { id: number; archived: boolean }) => setArchived(db, key, id, archived)),
    remove: useWrite((id: number) => deleteRow(db, key, id)),
  }
}
