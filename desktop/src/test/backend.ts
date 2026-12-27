import { mockIPC } from '@tauri-apps/api/mocks'
import type { LastRun, Manifest, Status } from '@/backup/api'

export const lastRun = (over: Partial<LastRun> = {}): LastRun => ({
  at: Date.now(),
  savedAt: Date.now(),
  file: 'x.atbackup',
  error: null,
  written: [],
  ...over,
})

const MAC = { id: 'mac', kind: 'mac', path: '/Users/me/Documents' } as const

/** Backed up today, on this Mac only, with iCloud Drive available. */
export const status = (over: Partial<Status> = {}): Status => ({
  places: [MAC],
  found: [
    { kind: 'mac', path: MAC.path },
    { kind: 'icloud', path: '/Users/me/Library/Mobile Documents/com~apple~CloudDocs' },
    { kind: 'google', path: null },
  ],
  encrypt: false,
  last: { mac: lastRun() },
  undo: null,
  changedAt: 0,
  ...over,
})

export const manifest = (over: Partial<Manifest> = {}): Manifest => ({
  appVersion: '0.1.0',
  createdAt: new Date(2026, 11, 20, 14, 30).getTime(),
  matches: 42,
  paidCents: 315000,
  expenses: 3,
  ...over,
})

type Handler = (args: Record<string, unknown>) => unknown

/** Answers the app's commands. Returns the calls made, for tests to look at. */
export function mockBackend(initial = status(), over: Record<string, Handler> = {}) {
  let current = initial
  const calls: { cmd: string; args: Record<string, unknown> }[] = []
  const handlers: Record<string, Handler> = {
    prepare_data_folder: () => null,
    about_app: () => ({ version: '0.1.0', updates: false }),
    has_route_key: () => false,
    has_map_key: () => false,
    model_state: () => 'none',
    backup_status: () => current,
    set_backup_places: ({ places }) => (current = { ...current, places: places as Status['places'] }),
    set_backup_password: ({ password }) => (current = { ...current, encrypt: password !== null }),
    back_up: () => (current = { ...current, last: Object.fromEntries(current.places.map((p) => [p.id, lastRun()])) }),
    ...over,
  }
  mockIPC((cmd, args) => {
    calls.push({ cmd, args: args as Record<string, unknown> })
    const handler = handlers[cmd]
    if (!handler) return Promise.reject(`no mock for ${cmd}`)
    return handler(args as Record<string, unknown>)
  })
  return { calls, called: (cmd: string) => calls.filter((c) => c.cmd === cmd) }
}
