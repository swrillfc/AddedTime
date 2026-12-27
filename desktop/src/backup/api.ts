import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { useFilter } from '@/app/filterStore'

export type PlaceKind = 'mac' | 'icloud' | 'google' | 'folder'
/** `path` is the folder that holds, or will hold, "Added Time Backups". */
export type Place = { id: string; kind: PlaceKind; path: string }
export type Found = { kind: PlaceKind; path: string | null }
export type LastRun = {
  at: number
  /** When it last worked. */
  savedAt: number | null
  file: string | null
  error: string | null
  written: string[]
}
export type Undo = { replacedAt: number; matches: number | null }
export type Status = {
  places: Place[]
  found: Found[]
  encrypt: boolean
  last: Record<string, LastRun>
  undo: Undo | null
  /** When the data last changed. */
  changedAt: number | null
}
export type Manifest = {
  appVersion: string
  createdAt: number
  matches: number
  paidCents: number
  expenses: number
}

export type FailureKind =
  | 'notABackup'
  | 'passwordNeeded'
  | 'wrongPassword'
  | 'damaged'
  | 'tooNew'
  | 'noPassword'
  | 'io'

/** The message is written for the owner, in `BackupError` in Rust. */
export class BackupFailure extends Error {
  kind: FailureKind
  constructor(kind: FailureKind, message: string) {
    super(message)
    this.kind = kind
  }
}

const call = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
  invoke<T>(cmd, args).catch((e: unknown) => {
    const failure = e as Partial<BackupFailure> | null
    throw failure?.kind && failure.message
      ? new BackupFailure(failure.kind, failure.message)
      : new BackupFailure('io', String(e))
  })

export const getStatus = () => call<Status>('backup_status')
export const setPlaces = (places: Place[]) => call<Status>('set_backup_places', { places })
export const setPassword = (password: string | null) => call<Status>('set_backup_password', { password })
/** Failures at a place are in the status, not thrown. */
export const backUp = (trigger: 'manual' | 'auto') => call<Status>('back_up', { trigger })
export const inspectBackup = (path: string, password?: string) =>
  call<Manifest>('inspect_backup', { path, password: password ?? null })
/** Both restart the app once the data is ready to be swapped in. */
export const importBackup = (path: string, password?: string) => {
  // Its choices point at rows of the data being replaced.
  useFilter.getState().clear()
  return call<void>('import_backup', { path, password: password ?? null })
}
export const undoImport = () => {
  useFilter.getState().clear()
  return call<void>('undo_import')
}

export const pickBackupFile = () =>
  open({ title: 'Choose a backup', filters: [{ name: 'Added Time backup', extensions: ['atbackup'] }] })
export const pickFolder = () => open({ title: 'Choose where to keep backups', directory: true })
