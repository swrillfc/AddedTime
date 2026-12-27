import { createTestDb } from './testDb'

const fee = (columns: string, values: string) => ({
  sql: `INSERT INTO fees (amount_cents, ${columns}) VALUES (6000, ${values})`,
  params: [],
})

test('a disputed fee can be partly paid', async () => {
  const db = createTestDb()
  await db.batch([fee('status, paid_on, paid_cents', "'disputed', '2026-09-20', 4000")])
  await expect(db.batch([fee('status', "'paid'")])).rejects.toThrow(/CHECK/)
  await expect(db.batch([fee('paid_cents', '4000')])).rejects.toThrow(/CHECK/)
})

test('a fee schedule cannot end before it starts', async () => {
  const sql = `INSERT INTO fee_schedules (amount_cents, effective_from, effective_to) VALUES (1, '2026-08-01', '2026-07-01')`
  await expect(createTestDb().batch([{ sql, params: [] }])).rejects.toThrow(/CHECK/)
})

test('the database itself refuses a name that differs only by case', async () => {
  const db = createTestDb()
  await expect(db.batch([{ sql: "INSERT INTO tags (name) VALUES ('assessed')", params: [] }])).rejects.toThrow(/UNIQUE/)
})

// Changing a CHECK means rebuilding the table, which would cascade to its children.
test.each([
  ["INSERT INTO leagues (name, kind) VALUES ('A', 'showcase')"],
  ["INSERT INTO roles (code, name, family) VALUES ('VAR', 'Video Assistant', 'video')"],
  ["INSERT INTO workouts (source, started_at, ended_at, imported_at) VALUES ('added_time_watch', 0, 1, 0)"],
])('lists that may grow are not fixed by the schema: %s', async (sql) => {
  await expect(createTestDb().batch([{ sql, params: [] }])).resolves.toHaveLength(1)
})
