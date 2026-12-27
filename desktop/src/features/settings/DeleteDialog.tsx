import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import type { TaxonomyDef } from '@/domain/taxonomies/definitions'
import type { Row } from '@/domain/taxonomies/validate'
import { useTaxonomy } from './useTaxonomy'

export function DeleteDialog({ def, row, onClose }: { def: TaxonomyDef; row: Row; onClose: () => void }) {
  const { remove, setArchived } = useTaxonomy(def.key)
  const usedBy = remove.data?.usedBy ?? 0
  const error = remove.error ?? setArchived.error

  return (
    <Dialog title={`Delete ${row[def.titleField]}?`} onClose={onClose}>
      <p className="text-muted-foreground">
        {usedBy
          ? `Used by ${usedBy} ${usedBy === 1 ? 'record' : 'records'}, so it cannot be deleted. ${
              row.archived ? 'It is already archived.' : 'Archive it to hide it from new entries.'
            }`
          : 'This cannot be undone.'}
      </p>
      {error && (
        <div className="mt-4">
          <ErrorNote what="This could not be changed." error={error} />
        </div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {!usedBy ? (
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate(row.id, { onSuccess: (r) => r.deleted && onClose() })}
          >
            Delete
          </Button>
        ) : (
          !row.archived && (
            <Button
              disabled={setArchived.isPending}
              onClick={() => setArchived.mutate({ id: row.id, archived: true }, { onSuccess: onClose })}
            >
              Archive
            </Button>
          )
        )}
      </div>
    </Dialog>
  )
}
