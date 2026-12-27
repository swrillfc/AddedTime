# Phase 1: Scaffold and SQLite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Mac app that opens to the six-section dashboard shell, creates its database on first launch, and lets the user edit their own lists in Settings.

**Architecture:** React renders everything. Reads go through `plugin-sql`; every write goes through one Rust command, `db_batch`, which runs a list of statements in a single transaction. All SQL sits behind a small `Db` interface, so tests run the real schema in Node's built-in SQLite with no Tauri.

**Tech Stack:** Tauri 2.13, Rust, sqlx 0.9.1, React 19, TypeScript 7, Vite 8, Tailwind 4, shadcn/ui, TanStack Query 5, react-router 8, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-27-desktop-app-design.md` and `docs/superpowers/specs/2026-12-27-desktop-app-schema.sql`

## Global Constraints

- All app code lives in `desktop/`. Do not touch the root `README.md` or `Privacy`.
- Tauri stays on major version 2. crates.io lists a 3.0 alpha as newest; do not take it.
- `sqlx` must resolve to the same version `tauri-plugin-sql` uses (0.9.1).
- Bundle identifier: `com.addedtimewatchworks.desktop`. It names the data folder, so it cannot change once real data exists. Product name: `Added Time Desktop`.
- Database URL, identical in Rust and TypeScript: `sqlite:addedtime.db`.
- Booleans are bound as 0/1. Money is integer cents. SQL placeholders are `?`.
- `src/domain/` imports neither React nor Tauri.
- Add a package, plugin or permission only in the phase that uses it. Phase 1 uses no `fs`, `dialog`, `http`, `opener`, `keyring`, `zustand`, `recharts` or `leaflet`.
- Dark theme is the default. No em dashes in interface text or docs.
- Every commit message ends with the session's attribution lines.

## Changes From the Spec

1. **No `sql:allow-execute` permission.** With `db_batch` handling all writes, the page needs only read access through the plugin. One write path also avoids the plugin storing `true` as text.
2. **No `preload`.** A failed migration during preload stops the app before a window appears. Opening the database from the page lets the app show what went wrong.

## Moved to Later Phases

- Filter bar, venues and backup: phase 2, before real matches are entered.
- Fee schedules, mileage rates and tax years: phase 3. Their tables and seed rows exist now.
- Report templates: phase 2.

## Review Focus

1. Adding "u12 " when "U12" exists: refused as a duplicate, ignoring case and outer spaces (Task 5).
2. Deleting a league or tag already in use: refused with a count and an offer to archive. The schema would otherwise silently cascade to fee schedules or tagged matches (Tasks 5 and 6).
3. The database cannot open or migrate: a readable screen with the error, never a blank window (Task 4).
4. A multi-part save fails midway: nothing is kept (Task 3).
5. Blank name, or letters in a number box: a message beside the field, and nothing saved (Tasks 5 and 6).

## File Map

| File (under `desktop/`) | Responsibility |
|---|---|
| `src/main.tsx`, `src/app/App.tsx` | Providers and routes |
| `src/app/nav.ts`, `src/app/Shell.tsx` | Six sections; sidebar and page frame |
| `src/app/DbGate.tsx` | Loading, error or app, depending on the database |
| `src/db/types.ts` | `Db`, `Statement`, `Param` |
| `src/db/tauriDb.ts` | `Db` over Tauri |
| `src/db/testDb.ts` | `Db` over `node:sqlite`, tests only |
| `src/domain/taxonomies/definitions.ts` | The nine editable lists and their fields |
| `src/domain/taxonomies/validate.ts` | Form values to clean row, or field errors |
| `src/db/taxonomies.ts` | List, save, archive, usage count, delete |
| `src/features/settings/*` | Settings screen |
| `src-tauri/src/db.rs` | Migration list, `run_batch`, `db_batch` |
| `src-tauri/migrations/0001_init.sql` | The approved schema, copied unchanged |

---

### Task 1: Frontend shell

**Files:**
- Create: `desktop/package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `components.json`, `.gitignore`, `src/main.tsx`, `src/index.css`, `src/app/nav.ts`, `src/app/App.tsx`, `src/app/Shell.tsx`, `src/test/setup.ts`
- Test: `desktop/src/app/Shell.test.tsx`

**Interfaces:**
- Produces: `NAV: { path: string; label: string; icon: LucideIcon }[]`; `AppRoutes(): JSX.Element` exported from `App.tsx` without a router around it; npm scripts `dev`, `build` (`tsc --noEmit && vite build`), `test` (`vitest run`), `tauri`.

- [ ] **Step 1: Scaffold.** Vite React TypeScript in `desktop/`, Tailwind through `@tailwindcss/vite`, alias `@` to `src`, shadcn/ui initialised with `button input label select dialog table badge switch`. In `vite.config.ts`: port 5173, `strictPort: true`, `clearScreen: false`, ignore `**/src-tauri/**`, build target `safari16`. Vitest uses `jsdom` and `src/test/setup.ts`, which loads `@testing-library/jest-dom/vitest`. Put `class="dark"` on `<html>`. Ignore `node_modules`, `dist`, `src-tauri/target`, `src-tauri/gen`.

- [ ] **Step 2: Write the failing tests**

```tsx
const at = (path: string) =>
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>)

test('sidebar lists the six sections in order', () => {
  at('/')
  const links = within(screen.getByRole('navigation')).getAllByRole('link')
  expect(links.map(l => l.textContent)).toEqual([
    'Dashboard', 'Matches & Reports', 'Finances & Taxes',
    'Pitch Analytics & Heatmaps', 'Integrations / Import', 'Settings',
  ])
})

test.each([['/', 'Dashboard'], ['/matches', 'Matches & Reports'], ['/finances', 'Finances & Taxes'],
  ['/pitch', 'Pitch Analytics & Heatmaps'], ['/integrations', 'Integrations / Import'], ['/settings', 'Settings']])(
  '%s shows its heading and marks its link current', (path, label) => {
    at(path)
    expect(screen.getByRole('heading', { level: 1, name: label })).toBeInTheDocument()
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent(label)
  })

test('an unknown address goes to the dashboard', () => {
  at('/nope')
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
})
```

- [ ] **Step 3: Run `npm test`.** Expected: FAIL, `AppRoutes` not found.
- [ ] **Step 4: Implement `NAV`, `Shell` and `AppRoutes`.** `main.tsx` wraps `AppRoutes` in `HashRouter`, because the packaged app has no server to answer deep links. Unbuilt sections show their heading and one line saying which phase brings them. Load the frontend-design skill before styling.
- [ ] **Step 5: Run `npm test` and `npm run build`.** Expected: 8 tests pass; build exits 0.
- [ ] **Step 6: Commit** `desktop/` as "Add desktop frontend shell".

---

### Task 2: Tauri shell and first migration

**Files:**
- Create: `desktop/src-tauri/Cargo.toml`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `icons/`, `migrations/0001_init.sql`, `src/main.rs`, `src/lib.rs`, `src/db.rs`

**Interfaces:**
- Produces, in `db.rs`: `pub const DB_URL: &str = "sqlite:addedtime.db"`; `pub const INIT_SQL: &str` (via `include_str!`); `pub fn migrations() -> Vec<tauri_plugin_sql::Migration>`; and a test helper `async fn test_pool() -> SqlitePool`, which is in-memory with `max_connections(1)` and `INIT_SQL` applied through `sqlx::raw_sql`.

- [ ] **Step 1: Install Linux build libraries (cloud only).** `apt-get install -y libwebkit2gtk-4.1-dev build-essential libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`.

- [ ] **Step 2: Create the Rust project.** Dependencies: `tauri` 2.13, `tauri-plugin-sql` 2.7 with `sqlite`, `sqlx` 0.9.1 with `default-features = false` and `["sqlite", "runtime-tokio"]`, `serde` with `derive`, `serde_json`; dev: `tokio` with `macros` and `rt-multi-thread`; build: `tauri-build` 2.8. Copy the approved schema to `migrations/0001_init.sql` with `cp`. Generate icons with `npm run tauri icon` from a plain placeholder.

`tauri.conf.json` values: `devUrl` `http://localhost:5173`, `frontendDist` `../dist`, `beforeDevCommand` `npm run dev`, `beforeBuildCommand` `npm run build`; window `main`, 1440 x 900, minimum 1100 x 700; CSP `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src ipc: http://ipc.localhost`; `devCsp` null, because Vite's hot reload injects inline scripts; bundle target `app`, `minimumSystemVersion` `13.0`, `signingIdentity` `-`.

`capabilities/default.json` permissions, complete: `["core:default", "sql:default"]`.

- [ ] **Step 3: Write the failing tests in `db.rs`**

```rust
#[tokio::test]
async fn schema_loads_with_seed_data() {
    let pool = test_pool().await;
    for (table, want) in [("roles", 4), ("age_groups", 10), ("misconduct_codes", 10),
                          ("payout_platforms", 7), ("expense_categories", 8), ("mileage_rates", 3)] {
        let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) FROM {table}")))
            .fetch_one(&pool).await.unwrap();
        assert_eq!(n, want, "{table}");
    }
}

#[tokio::test]
async fn foreign_keys_are_enforced() {
    let pool = test_pool().await;
    let r = sqlx::query("INSERT INTO fields (venue_id, name) VALUES (999, 'x')").execute(&pool).await;
    assert!(r.unwrap_err().to_string().contains("FOREIGN KEY"));
}

#[test]
fn migration_versions_are_unique_and_ascending() {
    let v: Vec<i64> = migrations().iter().map(|m| m.version).collect();
    assert!(v.windows(2).all(|w| w[0] < w[1]));
    assert_eq!(v[0], 1);
}
```

- [ ] **Step 4: Run `cargo test` in `src-tauri`.** Expected: FAIL to compile, `migrations` and `test_pool` missing.
- [ ] **Step 5: Implement `db.rs`,** and register the SQL plugin with `add_migrations(DB_URL, migrations())` in `lib.rs`.
- [ ] **Step 6: Run `cargo test`, `cargo clippy -- -D warnings` and `cargo tree -i sqlx`.** Expected: 3 pass, no warnings, one sqlx version.
- [ ] **Step 7: Commit** as "Add Tauri shell and initial SQLite migration". From here `0001_init.sql` is frozen: sqlx checksums applied migrations, so schema changes go in `0002` and up.

---

### Task 3: Transactional writes (`db_batch`)

**Files:**
- Modify: `desktop/src-tauri/src/db.rs`, `desktop/src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: `test_pool()`, `DB_URL`.
- Produces:

```rust
#[derive(Deserialize)] pub struct Statement { pub sql: String, pub params: Vec<serde_json::Value> }
#[derive(Serialize, Debug, PartialEq)] #[serde(rename_all = "camelCase")]
pub struct BatchResult { pub rows_affected: u64, pub last_insert_id: i64 }
pub async fn run_batch(pool: &SqlitePool, statements: Vec<Statement>) -> Result<Vec<BatchResult>, String>
#[tauri::command] pub async fn db_batch(instances: State<'_, DbInstances>, statements: Vec<Statement>) -> Result<Vec<BatchResult>, String>
```

Parameter rules: null, string, integer and float bind as themselves; booleans bind as 0/1; `{"$ref": n}` binds the `last_insert_id` of statement `n` in the same batch, so a match and its cards can save together; anything else is an error starting `statement {i}, param {j}:`. SQL errors start `statement {i}:`.

- [ ] **Step 1: Write the failing tests** (helper `st(sql, json!([...])) -> Statement`)

```rust
#[tokio::test]
async fn a_failed_statement_undoes_the_whole_batch() {
    let pool = test_pool().await;
    let err = run_batch(&pool, vec![
        st("INSERT INTO tags (name) VALUES (?)", json!(["Derby"])),
        st("INSERT INTO tags (name) VALUES (?)", json!(["Derby"])),
    ]).await.unwrap_err();
    assert!(err.starts_with("statement 1:") && err.contains("UNIQUE"), "{err}");
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM tags WHERE name = 'Derby'").fetch_one(&pool).await.unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn ref_links_a_child_to_its_new_parent() {
    let pool = test_pool().await;
    let r = run_batch(&pool, vec![
        st("INSERT INTO venues (name) VALUES (?)", json!(["Complex"])),
        st("INSERT INTO fields (venue_id, name) VALUES (?, ?)", json!([{"$ref": 0}, "1"])),
        st("INSERT INTO fields (venue_id, name) VALUES (?, ?)", json!([{"$ref": 0}, "2"])),
    ]).await.unwrap();
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM fields WHERE venue_id = ?")
        .bind(r[0].last_insert_id).fetch_one(&pool).await.unwrap();
    assert_eq!(n, 2);
}

#[tokio::test]
async fn values_keep_their_types() {
    let pool = test_pool().await;
    run_batch(&pool, vec![st("INSERT INTO assigners (name, issues_1099, notes) VALUES (?, ?, ?)", json!(["A", true, null]))]).await.unwrap();
    let (flag, notes): (i64, Option<String>) = sqlx::query_as("SELECT issues_1099, notes FROM assigners").fetch_one(&pool).await.unwrap();
    assert_eq!((flag, notes), (1, None));
    let big: i64 = 1_798_000_000_123;
    run_batch(&pool, vec![st("INSERT INTO workouts (source, started_at, ended_at, imported_at) VALUES ('fit', ?, ?, 0)", json!([big, big]))]).await.unwrap();
    assert_eq!(sqlx::query_scalar::<_, i64>("SELECT started_at FROM workouts").fetch_one(&pool).await.unwrap(), big);
}

#[tokio::test]
async fn bad_params_are_named_and_nothing_is_kept() {
    let pool = test_pool().await;
    for bad in [json!([[1, 2]]), json!([{"$ref": 5}]), json!([{"x": 1}])] {
        let err = run_batch(&pool, vec![
            st("INSERT INTO tags (name) VALUES ('Temp')", json!([])),
            st("INSERT INTO tags (name) VALUES (?)", bad)]).await.unwrap_err();
        assert!(err.starts_with("statement 1, param 0:"), "{err}");
    }
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM tags WHERE name = 'Temp'").fetch_one(&pool).await.unwrap();
    assert_eq!(n, 0);
}
```

- [ ] **Step 2: Run `cargo test`.** Expected: FAIL to compile, `run_batch` missing.
- [ ] **Step 3: Implement.** Open with `pool.begin_with("BEGIN IMMEDIATE")`, so a second writer waits up front instead of failing halfway. `db_batch` clones the pool for `DB_URL` out of `DbInstances` and releases the lock before running; if it is absent, return `database not open`. Register it in `generate_handler!`.
- [ ] **Step 4: Run `cargo test` and clippy.** Expected: 7 pass, no warnings.
- [ ] **Step 5: Commit** as "Add transactional db_batch command".

---

### Task 4: Database client and startup gate

**Files:**
- Create: `desktop/src/db/types.ts`, `src/db/tauriDb.ts`, `src/db/testDb.ts`, `src/app/DbGate.tsx`
- Modify: `desktop/src/main.tsx`
- Test: `desktop/src/db/tauriDb.test.ts`, `src/db/testDb.test.ts`, `src/app/DbGate.test.tsx`

**Interfaces:**
- Consumes: the `db_batch` command, invoked with `{ statements }`.
- Produces:

```ts
export type Param = string | number | boolean | null | { $ref: number }
export type Statement = { sql: string; params: Param[] }
export type BatchResult = { rowsAffected: number; lastInsertId: number }
export interface Db {
  select<T>(sql: string, params?: Param[]): Promise<T[]>
  batch(statements: Statement[]): Promise<BatchResult[]>
}
export function openDb(): Promise<Db>     // tauriDb.ts
export function createTestDb(): Db        // testDb.ts, runs 0001_init.sql
export function DbGate(props: { open?: () => Promise<Db>; children: ReactNode }): JSX.Element
export function useDb(): Db               // from DbGate.tsx
```

`openDb` caches its promise for the life of the page, **including a rejected one**. Two reasons: React's development mode mounts twice, which would open two pools; and the plugin discards its migration list before running it, so a second attempt after a failure would open an unmigrated database and appear to work. The error screen therefore says to quit and reopen, and has no Retry button.

- [ ] **Step 1: Write the failing tests**

```ts
// testDb.test.ts: the double must behave like Rust
test('rolls back the whole batch', async () => {
  const db = createTestDb(); const s = { sql: 'INSERT INTO tags (name) VALUES (?)', params: ['Derby'] }
  await expect(db.batch([s, s])).rejects.toThrow(/^statement 1:.*UNIQUE/)
  expect(await db.select('SELECT * FROM tags WHERE name = ?', ['Derby'])).toEqual([])
})
test('binds booleans as 0/1 and resolves $ref', async () => {
  const db = createTestDb()
  await db.batch([{ sql: 'INSERT INTO assigners (name, issues_1099) VALUES (?, ?)', params: ['A', true] },
    { sql: 'INSERT INTO leagues (name, default_assigner_id) VALUES (?, ?)', params: ['L', { $ref: 0 }] }])
  expect(await db.select('SELECT a.issues_1099 f FROM leagues l JOIN assigners a ON a.id = l.default_assigner_id')).toEqual([{ f: 1 }])
})

// tauriDb.test.ts: mockIPC answers plugin:sql|load, plugin:sql|select, db_batch; reset modules between tests
test('opens once however often it is called', async () => {
  await Promise.all([openDb(), openDb()]); expect(loadCalls).toBe(1)
})
test('a failed open is not retried', async () => {
  failLoad = 'migration 1 failed'
  await expect(openDb()).rejects.toThrow('migration 1 failed')
  await expect(openDb()).rejects.toThrow('migration 1 failed')
  expect(loadCalls).toBe(1)
})

// DbGate.test.tsx
test('shows the reason when the database cannot open', async () => {
  render(<DbGate open={() => Promise.reject(new Error('disk is full'))}><p>app</p></DbGate>)
  expect(await screen.findByRole('alert')).toHaveTextContent('disk is full')
  expect(screen.queryByText('app')).toBeNull()
})
test('shows the app once open', async () => {
  render(<DbGate open={async () => createTestDb()}><p>app</p></DbGate>)
  expect(await screen.findByText('app')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, modules missing.
- [ ] **Step 3: Implement.** Tauri rejects with plain strings; wrap them in `Error`. In `testDb.ts`, get SQLite through `process.getBuiltinModule('node:sqlite')`, so Vite does not try to bundle it, and return plain objects. Alert copy: heading "Your database could not be opened", the reason, then "Nothing has been deleted. Quit Added Time Desktop and open it again. If this keeps happening, keep a copy of the message above."
- [ ] **Step 4: Run `npm test` and `npm run build`.** Expected: 14 tests pass; `grep -r "node:sqlite" dist` finds nothing.
- [ ] **Step 5: Commit** as "Add database client and startup gate".

---

### Task 5: Editable lists, logic and queries

**Files:**
- Create: `desktop/src/domain/taxonomies/definitions.ts`, `src/domain/taxonomies/validate.ts`, `src/db/taxonomies.ts`
- Test: `desktop/src/domain/taxonomies/validate.test.ts`, `src/db/taxonomies.test.ts`

**Interfaces:**
- Consumes: `Db`, `createTestDb()`.
- Produces:

```ts
export type TaxonomyKey = 'leagues' | 'assigners' | 'age_groups' | 'roles' | 'tags'
  | 'misconduct_codes' | 'payout_platforms' | 'expense_categories' | 'seasons'   // also the table names
export type Field = { name: string; label: string; required?: boolean; unique?: boolean } & (
  | { type: 'text' | 'date' | 'flag' } | { type: 'integer'; min: number; max: number }
  | { type: 'choice'; options: { value: string; label: string }[] } | { type: 'ref'; to: TaxonomyKey })
export type TaxonomyDef = { key: TaxonomyKey; label: string; singular: string; fields: Field[]
  orderBy: string; canArchive: boolean; usedBy: { table: string; column: string }[] }
export const TAXONOMIES: Record<TaxonomyKey, TaxonomyDef>
export type Row = { id: number; archived?: 0 | 1 } & Record<string, string | number | null>
export type Validation = { ok: true; values: Record<string, string | number | null> } | { ok: false; errors: Record<string, string> }
export function validate(def: TaxonomyDef, raw: Record<string, unknown>, existing: Row[], editingId?: number): Validation

export function listRows(db: Db, key: TaxonomyKey, opts?: { includeArchived?: boolean }): Promise<Row[]>
export function saveRow(db: Db, key: TaxonomyKey, raw: Record<string, unknown>, id?: number): Promise<Validation>
export function setArchived(db: Db, key: TaxonomyKey, id: number, archived: boolean): Promise<void>
export function usageCount(db: Db, key: TaxonomyKey, id: number): Promise<number>
export function deleteRow(db: Db, key: TaxonomyKey, id: number): Promise<{ deleted: boolean; usedBy: number }>
```

Every column in the matching table gets a field, except `id`, `archived` and `sort_order`. `usedBy` lists every foreign key pointing at the table, **including cascading ones**. `seasons` has no `archived` column, so `canArchive` is false. Unique fields: `name` everywhere except `code` for roles; misconduct codes are unique on code, card and edition together, reported on `code`. `is_second_caution` is editable. Ranges: `half_minutes` 5 to 60, `deductible_pct` 0 to 100, `pay_lag_days` 0 to 365.

Messages: `Required`; `Already in this list`, or `Already in this list (archived)`; `Enter a whole number from {min} to {max}`; `Enter a valid date`; `End date is before the start date`.

- [ ] **Step 1: Write the failing tests**

```ts
// validate.test.ts, existing = [{ id: 1, name: 'U12', half_minutes: 30, archived: 0 }]
test.each([
  ['blank name', { name: '   ', half_minutes: '30' }, { name: 'Required' }],
  ['same name, other case and spaces', { name: 'u12 ', half_minutes: '30' }, { name: 'Already in this list' }],
  ['letters in a number', { name: 'U10', half_minutes: 'abc' }, { half_minutes: 'Enter a whole number from 5 to 60' }],
  ['decimal', { name: 'U10', half_minutes: '32.5' }, { half_minutes: 'Enter a whole number from 5 to 60' }],
  ['out of range', { name: 'U10', half_minutes: '90' }, { half_minutes: 'Enter a whole number from 5 to 60' }],
])('%s is refused', (_, raw, errors) =>
  expect(validate(TAXONOMIES.age_groups, raw, existing)).toEqual({ ok: false, errors }))

test('trims, converts, and lets a row keep its own name', () =>
  expect(validate(TAXONOMIES.age_groups, { name: ' U12 ', half_minutes: '35' }, existing, 1))
    .toEqual({ ok: true, values: { name: 'U12', half_minutes: 35 } }))

test('season dates must be real and in order', () => {
  expect(validate(TAXONOMIES.seasons, { name: 'S', starts_on: '2026-02-30', ends_on: '2026-06-01' }, [])).toMatchObject({ errors: { starts_on: 'Enter a valid date' } })
  expect(validate(TAXONOMIES.seasons, { name: 'S', starts_on: '2026-08-01', ends_on: '2026-06-01' }, [])).toMatchObject({ errors: { ends_on: 'End date is before the start date' } })
})

// taxonomies.test.ts, against the real schema
test('usedBy covers every foreign key in the schema', async () => {
  const db = createTestDb()
  const fks = await db.select<{ t: string; c: string; p: string }>(
    `SELECT DISTINCT m.name t, f."from" c, f."table" p FROM sqlite_master m, pragma_foreign_key_list(m.name) f WHERE m.type = 'table'`)
  for (const def of Object.values(TAXONOMIES))
    expect(def.usedBy.map(u => `${u.table}.${u.column}`).sort())
      .toEqual(fks.filter(f => f.p === def.key && !(def.key === 'misconduct_codes' && f.c === 'card')).map(f => `${f.t}.${f.c}`).sort())
})
test('every list can be read', async () => {
  const db = createTestDb()
  for (const key of Object.keys(TAXONOMIES) as TaxonomyKey[]) await expect(listRows(db, key)).resolves.toBeInstanceOf(Array)
  expect((await listRows(db, 'age_groups')).map(r => r.name).slice(0, 2)).toEqual(['U12', 'U13'])
})
test('a league with a fee schedule is not deleted', async () => {
  const db = createTestDb(); await saveRow(db, 'leagues', { name: 'NCYSA', kind: 'league' })
  const [{ id }] = await listRows(db, 'leagues')
  await db.batch([{ sql: 'INSERT INTO fee_schedules (league_id, amount_cents) VALUES (?, 5000)', params: [id] }])
  expect(await deleteRow(db, 'leagues', id)).toEqual({ deleted: false, usedBy: 1 })
  expect(await listRows(db, 'leagues')).toHaveLength(1)
})
test('an unused row is deleted; an archived one is hidden and still blocks its name', async () => {
  const db = createTestDb(); await saveRow(db, 'tags', { name: 'Derby' })
  const id = (await listRows(db, 'tags')).find(r => r.name === 'Derby')!.id
  await setArchived(db, 'tags', id, true)
  expect((await listRows(db, 'tags')).some(r => r.id === id)).toBe(false)
  expect(await saveRow(db, 'tags', { name: 'derby' })).toEqual({ ok: false, errors: { name: 'Already in this list (archived)' } })
  expect(await deleteRow(db, 'tags', id)).toEqual({ deleted: true, usedBy: 0 })
})
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, modules missing.
- [ ] **Step 3: Implement.** Table and column names in SQL come only from `TAXONOMIES`, never from form keys. New age groups and roles get `sort_order` of the current maximum plus 1. `saveRow` validates against all rows, archived included.
- [ ] **Step 4: Run `npm test`.** Expected: 25 tests pass.
- [ ] **Step 5: Commit** as "Add editable lists".

---

### Task 6: Settings screen

**Files:**
- Create: `desktop/src/features/settings/SettingsPage.tsx`, `TaxonomyTable.tsx`, `TaxonomyDialog.tsx`, `useTaxonomy.ts`
- Modify: `desktop/src/app/App.tsx` (routes `/settings` and `/settings/:key`), `desktop/src/main.tsx` (`QueryClientProvider`)
- Test: `desktop/src/features/settings/SettingsPage.test.tsx`

**Interfaces:**
- Consumes: everything Task 5 produces, `useDb()`.
- Produces: `useTaxonomy(key: TaxonomyKey, includeArchived?: boolean)` with `rows`, `save`, `setArchived`, `remove`. Query key `['taxonomy', key, includeArchived]`; writes invalidate `['taxonomy']`, since lists refer to each other. Phase 2 dropdowns reuse this.

Layout: list names on the left, the selected list as a table on the right.

```
Settings
 Leagues             Age Groups                     [ ] Show archived   [Add age group]
 Assigners           Name        Half length
 Age Groups  <       U12         30 min                        Edit  Archive  Delete
 Roles               U13         35 min                        Edit  Archive  Delete
```

- [ ] **Step 1: Write the failing tests** (rendered in `DbGate` with `createTestDb()`, a fresh `QueryClient`, `MemoryRouter`)

```tsx
test('adds an age group and shows it', async () => {
  await open('/settings/age_groups')
  await user.click(await screen.findByRole('button', { name: 'Add age group' }))
  await user.type(screen.getByLabelText('Name'), 'U10')
  await user.clear(screen.getByLabelText('Half length (minutes)'))
  await user.type(screen.getByLabelText('Half length (minutes)'), '25')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('cell', { name: 'U10' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})
test('a duplicate stays open with a message beside the field', async () => {
  await open('/settings/age_groups')
  await user.click(await screen.findByRole('button', { name: 'Add age group' }))
  await user.type(screen.getByLabelText('Name'), 'u12')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Already in this list')).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('u12')
})
test('deleting something in use offers to archive it', async () => {
  // db prepared with one match whose my_role_id is the CR role
  await open('/settings/roles')
  await user.click(await screen.findByRole('button', { name: 'Delete Centre Referee' }))
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  expect(await screen.findByText('Used by 1 record, so it cannot be deleted. Archive it to hide it from new entries.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Archive' }))
  await waitFor(() => expect(screen.queryByRole('cell', { name: 'Centre Referee' })).toBeNull())
})
test('a failed write is shown, not swallowed', async () => {
  // db.batch rejects with Error('statement 0: database is locked')
  await open('/settings/tags')
  await user.click(await screen.findByRole('button', { name: 'Add tag' }))
  await user.type(screen.getByLabelText('Name'), 'Derby')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('database is locked')
})
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement.** One dialog renders every list from its `Field[]`; no per-list components. New rows start from the schema's defaults (half length 45, deductible 100, kind `league`). `ref` fields offer active rows plus the current value if it is archived. Row buttons carry the row's name in their accessible label. Lists with `canArchive: false` show no Archive control. `/settings` opens Leagues; an unknown key goes there too.
- [ ] **Step 4: Run `npm test` and `npm run build`.** Expected: 29 tests pass; build exits 0.
- [ ] **Step 5: Look at it.** Run `npm run dev` with Playwright's `addInitScript` stubbing Tauri's IPC, and screenshot Settings and one dialog at 1440 x 900 and 1100 x 700. Check contrast, focus rings and overflow.
- [ ] **Step 6: Commit** as "Add Settings screen".

---

### Task 7: Run it for real

**Files:**
- Create: `desktop/README.md`

- [ ] **Step 1: Start the real app in the cloud.** `xvfb-run npm run tauri dev`. Confirm `addedtime.db` appears in the app's config folder and holds 35 tables plus `_sqlx_migrations`. Quit, start again, and confirm the migration count is still 1.
- [ ] **Step 2: Force a failure.** Replace a copy of the database with a text file, start the app, and screenshot the "could not be opened" screen. Restore the file.
- [ ] **Step 3: Write `desktop/README.md`.** Prerequisites (Xcode Command Line Tools, Rust, Node 22.13 or newer), `npm install`, `npm run tauri dev`, `npm run tauri build -- --bundles app`, where the `.app` lands, and the data folder `~/Library/Application Support/com.addedtimewatchworks.desktop/`. State that the app is ad-hoc signed.
- [ ] **Step 4: Run everything.** `npm test`, `npm run build`, `cargo test`, `cargo clippy -- -D warnings`. Expected: 29 and 7 tests pass, no warnings.
- [ ] **Step 5: Commit** as "Document building the desktop app".
- [ ] **Step 6: Owner's check, on the Mac.** Build and open the app; add a league; quit; reopen; the league is still there. Phase 1 is not complete until this passes, because the cloud environment cannot build a `.app`.
