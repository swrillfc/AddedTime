import { createTestDb } from './testDb'

// The double must behave like run_batch in src-tauri/src/db.rs.
test('rolls back the whole batch', async () => {
  const db = createTestDb()
  const insert = { sql: 'INSERT INTO tags (name) VALUES (?)', params: ['Derby'] }
  await expect(db.batch([insert, insert])).rejects.toThrow(/^statement 1:.*UNIQUE/)
  expect(await db.select('SELECT * FROM tags WHERE name = ?', ['Derby'])).toEqual([])
})

test('binds booleans as 0/1 and resolves $ref', async () => {
  const db = createTestDb()
  await db.batch([
    { sql: 'INSERT INTO assigners (name, issues_1099) VALUES (?, ?)', params: ['A', true] },
    { sql: 'INSERT INTO leagues (name, default_assigner_id) VALUES (?, ?)', params: ['L', { $ref: 0 }] },
  ])
  expect(
    await db.select('SELECT a.issues_1099 f FROM leagues l JOIN assigners a ON a.id = l.default_assigner_id'),
  ).toEqual([{ f: 1 }])
})

test('writes whole numbers as integers, as Rust does', async () => {
  const db = createTestDb()
  await db.batch([{ sql: 'INSERT INTO tags (name, color) VALUES (?, ? / 2)', params: [45, 5] }])
  expect(await db.select("SELECT name, color FROM tags WHERE name = '45'")).toEqual([{ name: '45', color: '2' }])
})

test('$ref to a statement that added no row is refused', async () => {
  const db = createTestDb()
  const child = { sql: 'INSERT INTO fields (venue_id, name) VALUES (?, ?)', params: [{ $ref: 0 }, 'A'] }
  const none = { sql: 'UPDATE tags SET color = NULL WHERE id = 999', params: [] }
  await expect(db.batch([none, child])).rejects.toThrow('statement 1, param 0: $ref names a statement that added no row')
  const some = { sql: 'UPDATE tags SET color = NULL', params: [] }
  await expect(db.batch([some, child])).rejects.toThrow('added no row')
})
