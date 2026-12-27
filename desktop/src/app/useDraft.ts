import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

/**
 * Form state that outlives the page, so looking something up elsewhere does not
 * lose what was typed. Kept in memory until it is saved or cleared.
 */
export function useDraft<T>(key: string, starting: T) {
  const client = useQueryClient()
  const queryKey = ['draft', key]
  const [kept] = useState(() => client.getQueryData<T>(queryKey))
  const [draft, setDraft] = useState<T>(kept ?? starting)
  const [changed, setChanged] = useState(kept !== undefined)

  return {
    draft,
    changed,
    change: (update: (draft: T) => T) => {
      const next = update(draft)
      client.setQueryDefaults(['draft'], { gcTime: Number.POSITIVE_INFINITY })
      client.setQueryData(queryKey, next)
      setDraft(next)
      setChanged(true)
    },
    /** Forgets the unsaved state and carries on from here. */
    reset: (next: T) => {
      client.removeQueries({ queryKey, exact: true })
      setDraft(next)
      setChanged(false)
    },
  }
}
