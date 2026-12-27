import { useWrite } from '@/app/useWrite'
import { DeleteOrArchive } from './DeleteOrArchive'

/** Asks before deleting something nothing else uses. */
export function Delete({ name, remove, onClose }: { name: string; remove: () => Promise<void>; onClose: () => void }) {
  const write = useWrite(remove)
  return (
    <DeleteOrArchive
      name={name}
      usedBy={0}
      users={['record', 'records']}
      archived={false}
      busy={write.isPending}
      error={write.error}
      onDelete={() => write.mutate(undefined, { onSuccess: onClose })}
      onArchive={() => {}}
      onClose={onClose}
    />
  )
}
