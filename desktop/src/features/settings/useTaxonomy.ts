import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDb } from '@/app/DbGate'
import { deleteRow, listRows, saveRow, setArchived } from '@/db/taxonomies'
import type { TaxonomyKey } from '@/domain/taxonomies/definitions'

export function useTaxonomy(key: TaxonomyKey, includeArchived = false) {
  const db = useDb()
  const client = useQueryClient()
  // Lists refer to each other, so any write refreshes them all.
  const onSuccess = () => client.invalidateQueries({ queryKey: ['taxonomy'] })

  return {
    rows: useQuery({
      queryKey: ['taxonomy', key, includeArchived],
      queryFn: () => listRows(db, key, { includeArchived }),
    }),
    save: useMutation({
      mutationFn: ({ raw, id }: { raw: Record<string, unknown>; id?: number }) => saveRow(db, key, raw, id),
      onSuccess,
    }),
    setArchived: useMutation({
      mutationFn: ({ id, archived }: { id: number; archived: boolean }) => setArchived(db, key, id, archived),
      onSuccess,
    }),
    remove: useMutation({ mutationFn: (id: number) => deleteRow(db, key, id), onSuccess }),
  }
}
