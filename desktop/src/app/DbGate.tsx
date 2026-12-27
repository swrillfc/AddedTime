import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { openDb } from '@/db/tauriDb'
import type { Db } from '@/db/types'
import { ImportSection } from '@/features/backup/ImportSection'

const DbContext = createContext<Db | null>(null)

export function useDb(): Db {
  const db = useContext(DbContext)
  if (!db) throw new Error('useDb must be used inside DbGate')
  return db
}

type State = { db: Db } | { error: string } | null

export function DbGate({ open = openDb, children }: { open?: () => Promise<Db>; children: ReactNode }) {
  const [state, setState] = useState<State>(null)

  useEffect(() => {
    let current = true
    open().then(
      (db) => current && setState({ db }),
      (e: unknown) => current && setState({ error: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      current = false
    }
    // Opened once, at startup.
  }, [])

  if (!state) return <p className="p-8 text-muted-foreground">Opening your database…</p>

  if ('error' in state)
    // No Retry button: see openDb.
    return (
      <div role="alert" className="mx-auto max-w-xl px-8 py-24">
        <h1 className="mb-4 text-2xl font-semibold">Your database could not be opened</h1>
        <p className="mb-4 rounded-md border border-caution bg-card px-4 py-3 break-words select-text">{state.error}</p>
        <p className="mb-6 text-muted-foreground">
          Nothing has been deleted. Quit Added Time Desktop and open it again. If this keeps happening, keep a copy of
          the message above, or go back to a backup.
        </p>
        <ImportSection />
      </div>
    )

  return <DbContext value={state.db}>{children}</DbContext>
}
