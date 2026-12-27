import { useMutation } from '@tanstack/react-query'
import { type SubmitEvent, useEffect, useState } from 'react'
import { type BackupFailure, importBackup, inspectBackup, pickBackupFile, type Undo, undoImport } from '@/backup/api'
import { useBackupStatus } from '@/backup/useBackup'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { count, formatCents, formatMoment } from '@/lib/format'

const RESTARTING = 'The app will restart when this is done.'

/** Also shown when the database will not open, so it needs only the backup commands. */
export function ImportSection() {
  const undo = useBackupStatus().data?.undo
  const [file, setFile] = useState<string | null>(null)
  const [undoing, setUndoing] = useState(false)
  const pick = useMutation({ mutationFn: pickBackupFile, onSuccess: setFile })

  return (
    <>
      <div className="flex gap-2">
        <Button variant="outline" disabled={pick.isPending} onClick={() => pick.mutate()}>
          Import a backup
        </Button>
        {undo && (
          <Button variant="outline" onClick={() => setUndoing(true)}>
            Undo import
          </Button>
        )}
      </div>
      {pick.error && <ErrorNote what="The file picker could not open." error={pick.error} />}
      {file && <ImportDialog path={file} onClose={() => setFile(null)} />}
      {undo && undoing && <UndoDialog undo={undo} onClose={() => setUndoing(false)} />}
    </>
  )
}

function ImportDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const inspect = useMutation<Awaited<ReturnType<typeof inspectBackup>>, BackupFailure, string | undefined>({
    mutationFn: (password) => inspectBackup(path, password),
  })
  const replace = useMutation({ mutationFn: () => importBackup(path, inspect.variables) })
  // Read once, when the file is chosen.
  useEffect(() => inspect.mutate(undefined), [])

  const kind = inspect.error?.kind
  const found = inspect.data
  // Stays locked once accepted: the app is about to restart.
  const busy = replace.isPending || replace.isSuccess

  if (kind === 'passwordNeeded' || kind === 'wrongPassword' || (password && inspect.isPending)) {
    const submit = (e: SubmitEvent) => {
      e.preventDefault()
      if (password) inspect.mutate(password)
    }
    return (
      <Dialog title="This backup has a password" onClose={onClose} dirty={password !== ''}>
        <form onSubmit={submit} className="flex flex-col gap-1.5">
          <label htmlFor="import-password">Password</label>
          <Input
            id="import-password"
            type="password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={kind === 'wrongPassword' || undefined}
            aria-describedby="import-password-error"
          />
          <p id="import-password-error" role="status" className="min-h-5 text-sm text-caution">
            {kind === 'wrongPassword' && inspect.error?.message}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!password || inspect.isPending}>
              Open
            </Button>
          </div>
        </form>
      </Dialog>
    )
  }

  if (!found)
    return (
      <Dialog title={inspect.error ? 'This file cannot be imported' : 'Checking the backup…'} onClose={onClose}>
        {inspect.error && <p className="break-words select-text">{inspect.error.message}</p>}
        <div className="mt-6 flex justify-end">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </Dialog>
    )

  return (
    <Dialog title="Replace your data with this backup?" onClose={busy ? () => {} : onClose}>
      <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
        <dt className="text-muted-foreground">Made</dt>
        <dd className="first-letter:uppercase">{formatMoment(found.createdAt)}</dd>
        <dt className="text-muted-foreground">Matches</dt>
        <dd>{count(found.matches, 'match', 'matches')}</dd>
        <dt className="text-muted-foreground">Fees</dt>
        <dd>{formatCents(found.paidCents)} received</dd>
        <dt className="text-muted-foreground">Expenses</dt>
        <dd>{count(found.expenses, 'expense')}</dd>
      </dl>
      <p className="text-muted-foreground">
        This replaces everything in the app with this backup. Your current data is set aside, and you can undo this.{' '}
        {RESTARTING}
      </p>
      {replace.error && (
        <div className="mt-4">
          <ErrorNote what="Your data was not changed." error={replace.error} />
        </div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button variant="destructive" disabled={busy} onClick={() => replace.mutate()}>
          {busy ? 'Importing…' : 'Replace my data'}
        </Button>
      </div>
    </Dialog>
  )
}

function UndoDialog({ undo, onClose }: { undo: Undo; onClose: () => void }) {
  const bringBack = useMutation({ mutationFn: undoImport })
  const busy = bringBack.isPending || bringBack.isSuccess
  return (
    <Dialog title="Undo the last import?" onClose={busy ? () => {} : onClose}>
      <p className="text-muted-foreground">
        Brings back the {undo.matches === null ? 'data' : count(undo.matches, 'match', 'matches')} from before the import
        ({formatMoment(undo.replacedAt)}). Anything you entered since then is set aside. {RESTARTING}
      </p>
      {bringBack.error && (
        <div className="mt-4">
          <ErrorNote what="Your data was not changed." error={bringBack.error} />
        </div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy} onClick={() => bringBack.mutate()}>
          {busy ? 'Bringing it back…' : 'Undo import'}
        </Button>
      </div>
    </Dialog>
  )
}
