import { readFileSync } from 'node:fs'
import { listRows } from './taxonomies'
import { createTestDb } from './testDb'

const migration = (file: string) => readFileSync(`src-tauri/migrations/${file}`, 'utf8')

test('the lists that come with the app use British spelling, and call the game football', async () => {
  const db = createTestDb()
  const names = [
    ...(await listRows(db, 'roles', { includeArchived: true })),
    ...(await listRows(db, 'misconduct_codes', { includeArchived: true })),
  ].map((r) => String(r.name ?? r.label))
  expect(names).toEqual(expect.arrayContaining(['Centre Referee', 'Unsporting behaviour']))
  expect(names.join('\n')).not.toMatch(/center|behavior|offense|soccer/i)
})

test('names someone changed themselves stay as they wrote them', () => {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') // hidden from Vite's bundler
  const db = new DatabaseSync(':memory:')
  db.exec(migration('0001_init.sql'))
  db.exec("UPDATE roles SET name = 'Center' WHERE code = 'CR'")
  db.exec(migration('0002_report_versions.sql'))
  expect(db.prepare("SELECT name FROM roles WHERE code = 'CR'").get()?.name).toBe('Center')
})
