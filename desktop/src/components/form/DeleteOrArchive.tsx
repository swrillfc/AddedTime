import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { count } from '@/lib/format'

/** Asks before deleting. Once `usedBy` says the item is in use, offers to archive it instead. */
export function DeleteOrArchive(props: {
  name: string
  usedBy: number
  /** What uses it: one, many. */
  users: [string, string]
  archived: boolean
  busy: boolean
  error: Error | null
  onDelete: () => void
  onArchive: () => void
  onClose: () => void
}) {
  const { name, usedBy, users, archived, busy, error, onDelete, onArchive, onClose } = props
  return (
    <Dialog title={`Delete ${name}?`} onClose={onClose}>
      <p className="text-muted-foreground">
        {usedBy
          ? `Used by ${count(usedBy, ...users)}, so it cannot be deleted. ${
              archived ? 'It is already archived.' : 'Archive it to hide it from new entries.'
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
          <Button variant="destructive" disabled={busy} onClick={onDelete}>
            Delete
          </Button>
        ) : (
          !archived && (
            <Button disabled={busy} onClick={onArchive}>
              Archive
            </Button>
          )
        )}
      </div>
    </Dialog>
  )
}
