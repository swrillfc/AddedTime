import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { SCHEMA_VERSION } from './types'

let calls: { cmd: string; args: unknown }[]
let failLoad: string | null
let version: number | null

beforeEach(() => {
  vi.resetModules() // openDb remembers its result for the life of the page
  calls = []
  failLoad = null
  version = SCHEMA_VERSION
  mockIPC((cmd, args) => {
    calls.push({ cmd, args })
    if (cmd === 'plugin:sql|load') {
      if (failLoad) return Promise.reject(failLoad) // Tauri rejects with plain strings
      return 'sqlite:addedtime.db'
    }
    if (cmd === 'plugin:sql|select') return [{ version }]
    if (cmd === 'db_batch') return Promise.reject('statement 0: database is locked')
  })
})
afterEach(() => clearMocks())

const loads = () => calls.filter((c) => c.cmd === 'plugin:sql|load').length
const fresh = async () => (await import('./tauriDb')).openDb

test('opens once however often it is called', async () => {
  const openDb = await fresh()
  await Promise.all([openDb(), openDb()])
  expect(loads()).toBe(1)
})

test('a failed open is not retried', async () => {
  failLoad = 'migration 1 failed'
  const openDb = await fresh()
  await expect(openDb()).rejects.toThrow('migration 1 failed')
  await expect(openDb()).rejects.toThrow('migration 1 failed')
  expect(loads()).toBe(1)
})

test('writes go to db_batch, and its message arrives as an Error', async () => {
  const db = await (await fresh())()
  const statements = [{ sql: 'DELETE FROM tags', params: [] }]
  await expect(db.batch(statements)).rejects.toThrow(new Error('statement 0: database is locked'))
  expect(calls.at(-1)).toEqual({ cmd: 'db_batch', args: { statements } })
})

// Reloading the page after a failed migration loads again, and this time the plugin migrates nothing.
test.each([
  [null, 'none'],
  [SCHEMA_VERSION + 1, String(SCHEMA_VERSION + 1)],
])('a database at version %s is refused', async (found, shown) => {
  version = found
  const openDb = await fresh()
  await expect(openDb()).rejects.toThrow(
    `This database is at version ${shown}, but the app needs version ${SCHEMA_VERSION}.`,
  )
})

test('the expected version is the newest migration', () => {
  const files = Object.keys(import.meta.glob('../../src-tauri/migrations/*.sql'))
  expect(Math.max(...files.map((f) => Number.parseInt(f.split('/').at(-1)!, 10)))).toBe(SCHEMA_VERSION)
})
