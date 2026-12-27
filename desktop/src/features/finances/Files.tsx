import { useMutation } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Button } from '@/components/ui/button'
import { addFile, type FileOwner, filesOf, removeFile, type StoredFile } from '@/db/finances'
import { useMoney } from './useFinances'

const call = <T,>(cmd: string, args?: Record<string, unknown>) =>
  invoke<T>(cmd, args).catch((e) => {
    throw new Error(String(e))
  })

/** After the record is gone. A copy that stays behind only takes up room. */
export async function deleteFiles(relPaths: string[]): Promise<void> {
  if (relPaths.length)
    await call('delete_receipts', { relPaths }).catch((e) => console.warn('A file was not removed:', e))
}

/** Receipts or certificates of one record, kept at once rather than with the form around them. */
export function Files({ owner, title }: { owner: FileOwner; title: string }) {
  const db = useDb()
  const { data: files = [] } = useMoney(['files', JSON.stringify(owner)], (db) => filesOf(db, owner))
  const add = useWrite(async () => {
    const file = await call<StoredFile | null>('add_receipt')
    if (file) await addFile(db, owner, file)
  })
  const remove = useWrite(async (id: number) => deleteFiles(await removeFile(db, owner, id)))
  const open = useMutation({
    mutationFn: (relPath: string) => call('open_receipt', { relPath }),
    networkMode: 'always',
  })
  const error = add.error ?? remove.error ?? open.error

  return (
    <section aria-label={title}>
      <h3 className="mb-1.5">{title}</h3>
      <ul>
        {files.map((f) => (
          <li key={f.id} className="flex items-center gap-2 border-t py-1">
            <span className="mr-auto min-w-0 break-words">{f.originalName}</span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Open ${f.originalName}`}
              onClick={() => open.mutate(f.relPath)}
            >
              Open
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${f.originalName}`}
              disabled={remove.isPending}
              onClick={() => remove.mutate(f.id)}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="outline"
        className="mt-1"
        disabled={add.isPending}
        onClick={() => add.mutate(undefined)}
      >
        Add file
      </Button>
      {error && (
        <p role="alert" className="mt-1.5 text-sm text-caution">
          {error.message}
        </p>
      )}
    </section>
  )
}
