import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

const keyOf = (key: string) => ['draft', key]

/** Whether a form left something unsaved, for pages that depend on it. */
export const hasDraft = (client: QueryClient, key: string) => client.getQueryData(keyOf(key)) !== undefined

/** Whether any form did, for what would lose it. */
export const hasAnyDraft = (client: QueryClient) => client.getQueriesData({ queryKey: ['draft'] }).length > 0

/**
 * Form state that outlives the page, so looking something up elsewhere does not
 * lose what was typed. Kept in memory until it is saved or cleared. Until
 * something is typed it is `starting`, even when that is read again.
 */
export function useDraft<T>(key: string, starting: T) {
  const client = useQueryClient()
  const queryKey = keyOf(key)
  const [typed, setTyped] = useState(() => client.getQueryData<T>(queryKey))
  const [carried, setCarried] = useState<T>()
  const draft = typed ?? carried ?? starting
  const latest = useRef(draft)
  latest.current = draft

  return {
    draft,
    changed: typed !== undefined,
    change: (update: (draft: T) => T) => {
      const next = update(latest.current)
      latest.current = next
      client.setQueryDefaults(['draft'], { gcTime: Number.POSITIVE_INFINITY })
      client.setQueryData(queryKey, next)
      setTyped(next)
    },
    /** Forgets what was typed, and carries on from `next` or from `starting`. */
    reset: (next?: T) => {
      client.removeQueries({ queryKey, exact: true })
      setTyped(undefined)
      setCarried(next)
    },
    /** False once something was typed after this version of the draft. */
    isLatest: (version: T) => latest.current === version,
  }
}
