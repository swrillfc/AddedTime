import { DeleteOrArchive } from '@/components/form/DeleteOrArchive'
import type { TaxonomyDef } from '@/domain/taxonomies/definitions'
import type { Row } from '@/domain/taxonomies/validate'
import { useTaxonomy } from './useTaxonomy'

export function DeleteDialog({ def, row, onClose }: { def: TaxonomyDef; row: Row; onClose: () => void }) {
  const { remove, setArchived } = useTaxonomy(def.key)
  return (
    <DeleteOrArchive
      name={String(row[def.titleField])}
      usedBy={remove.data?.usedBy ?? 0}
      users={['record', 'records']}
      archived={!!row.archived}
      busy={remove.isPending || setArchived.isPending}
      error={remove.error ?? setArchived.error}
      onDelete={() => remove.mutate(row.id, { onSuccess: (r) => r.deleted && onClose() })}
      onArchive={() => setArchived.mutate({ id: row.id, archived: true }, { onSuccess: onClose })}
      onClose={onClose}
    />
  )
}
