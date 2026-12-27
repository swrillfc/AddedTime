use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{AssertSqlSafe, SqlitePool};
use tauri::State;
use tauri_plugin_sql::{DbInstances, DbPool, Migration, MigrationKind};

/// Must match `DB_URL` in `src/db/tauriDb.ts`.
pub const DB_URL: &str = "sqlite:addedtime.db";

const INIT_SQL: &str = include_str!("../migrations/0001_init.sql");
const REPORT_VERSIONS_SQL: &str = include_str!("../migrations/0002_report_versions.sql");
const REGISTRATIONS_SQL: &str = include_str!("../migrations/0003_registrations.sql");
const MATCH_WEATHER_SQL: &str = include_str!("../migrations/0004_match_weather.sql");
const FINANCES_SQL: &str = include_str!("../migrations/0005_finances.sql");

/// Applied migrations are checksummed: never edit one that has shipped, add the next.
/// Never drop or rebuild a table in one: foreign keys are on, so its children would be deleted.
pub fn migrations() -> Vec<Migration> {
    vec![
        Migration { version: 1, description: "init", sql: INIT_SQL, kind: MigrationKind::Up },
        Migration { version: 2, description: "report versions", sql: REPORT_VERSIONS_SQL, kind: MigrationKind::Up },
        Migration { version: 3, description: "registrations", sql: REGISTRATIONS_SQL, kind: MigrationKind::Up },
        Migration { version: 4, description: "match weather", sql: MATCH_WEATHER_SQL, kind: MigrationKind::Up },
        Migration { version: 5, description: "finances", sql: FINANCES_SQL, kind: MigrationKind::Up },
    ]
}

#[derive(Deserialize)]
pub struct Statement {
    pub sql: String,
    pub params: Vec<Value>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BatchResult {
    pub rows_affected: u64,
    pub last_insert_id: i64,
}

/// Runs every statement in one transaction: all of them are kept, or none.
///
/// A param of `{"$ref": n}` is the row id inserted by statement `n` of the same
/// batch, so a parent and its children can be saved together.
pub async fn run_batch(pool: &SqlitePool, statements: Vec<Statement>) -> Result<Vec<BatchResult>, String> {
    // IMMEDIATE takes the write lock up front, so a second writer waits here
    // instead of failing part way. Dropping `tx` on any error rolls back.
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await.map_err(|e| e.to_string())?;
    let mut results: Vec<BatchResult> = Vec::with_capacity(statements.len());
    let mut added_row: Vec<bool> = Vec::with_capacity(statements.len());

    for (i, Statement { sql, params }) in statements.into_iter().enumerate() {
        let is_insert = sql.trim_start().get(..6).is_some_and(|word| word.eq_ignore_ascii_case("insert"));
        let mut query = sqlx::query(AssertSqlSafe(sql));
        for (j, param) in params.into_iter().enumerate() {
            let fail = |why: &str| format!("statement {i}, param {j}: {why}");
            query = match param {
                Value::Null => query.bind(None::<String>),
                Value::Bool(b) => query.bind(i64::from(b)),
                Value::String(s) => query.bind(s),
                Value::Number(n) => match (n.as_i64(), n.as_f64()) {
                    (Some(int), _) => query.bind(int),
                    (None, Some(float)) => query.bind(float),
                    _ => return Err(fail("number out of range")),
                },
                Value::Object(o) => {
                    let target = o.get("$ref").and_then(Value::as_u64).ok_or_else(|| fail("unsupported object"))?;
                    let parent =
                        results.get(target as usize).ok_or_else(|| fail("$ref must name an earlier statement"))?;
                    if !added_row[target as usize] {
                        return Err(fail("$ref names a statement that added no row"));
                    }
                    query.bind(parent.last_insert_id)
                }
                Value::Array(_) => return Err(fail("arrays are not supported")),
            };
        }
        let done = query.execute(&mut *tx).await.map_err(|e| format!("statement {i}: {e}"))?;
        // Otherwise the row id is left over from an earlier insert.
        added_row.push(is_insert && done.rows_affected() > 0);
        results.push(BatchResult { rows_affected: done.rows_affected(), last_insert_id: done.last_insert_rowid() });
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(results)
}

/// The pool the page opened through the SQL plugin.
pub async fn open_pool(instances: &DbInstances) -> Result<SqlitePool, String> {
    match instances.0.read().await.get(DB_URL) {
        Some(DbPool::Sqlite(pool)) => Ok(pool.clone()),
        _ => Err("database not open".into()),
    }
}

#[tauri::command]
pub async fn db_batch(
    instances: State<'_, DbInstances>,
    statements: Vec<Statement>,
) -> Result<Vec<BatchResult>, String> {
    run_batch(&open_pool(&instances).await?, statements).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sqlx::sqlite::SqlitePoolOptions;

    /// The real schema, in memory. One connection, because each in-memory
    /// connection is its own database.
    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for m in migrations() {
            sqlx::raw_sql(m.sql).execute(&pool).await.unwrap();
        }
        pool
    }

    #[tokio::test]
    async fn schema_loads_with_seed_data() {
        let pool = test_pool().await;
        for (table, want) in [
            ("roles", 4),
            ("age_groups", 10),
            ("misconduct_codes", 10),
            ("payout_platforms", 7),
            ("expense_categories", 8),
            ("mileage_rates", 3),
        ] {
            let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) FROM {table}")))
                .fetch_one(&pool)
                .await
                .unwrap();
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

    #[test]
    fn no_migration_drops_a_table() {
        for m in migrations() {
            assert!(!m.sql.to_uppercase().contains("DROP TABLE"), "migration {}: see desktop/README.md", m.version);
        }
    }

    #[tokio::test]
    async fn version_1_moves_to_the_newest_with_its_rows() {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::raw_sql("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
        let list = migrations();
        sqlx::raw_sql(list[0].sql).execute(&pool).await.unwrap();
        sqlx::raw_sql(
            "INSERT INTO leagues (name) VALUES ('Piedmont');
             INSERT INTO matches (match_date, timezone, league_id, my_role_id, home_team, away_team, created_at, updated_at)
             VALUES ('2026-09-12', 'America/New_York', 1, 1, 'A', 'B', 0, 0);",
        )
        .execute(&pool)
        .await
        .unwrap();
        for m in &list[1..] {
            sqlx::raw_sql(m.sql).execute(&pool).await.unwrap();
        }
        let (league, email): (String, Option<String>) =
            sqlx::query_as("SELECT l.name, l.report_email FROM matches m JOIN leagues l ON l.id = m.league_id")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!((league.as_str(), email), ("Piedmont", None));
        assert_eq!(list.last().unwrap().version, 5);
    }

    fn st(sql: &str, params: Value) -> Statement {
        Statement { sql: sql.into(), params: params.as_array().unwrap().clone() }
    }

    #[tokio::test]
    async fn a_failed_statement_undoes_the_whole_batch() {
        let pool = test_pool().await;
        let insert = || st("INSERT INTO tags (name) VALUES (?)", json!(["Derby"]));
        let err = run_batch(&pool, vec![insert(), insert()]).await.unwrap_err();
        assert!(err.starts_with("statement 1:") && err.contains("UNIQUE"), "{err}");
        let n: i64 =
            sqlx::query_scalar("SELECT count(*) FROM tags WHERE name = 'Derby'").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 0);
    }

    #[tokio::test]
    async fn ref_links_a_child_to_its_new_parent() {
        let pool = test_pool().await;
        let r = run_batch(
            &pool,
            vec![
                st("INSERT INTO venues (name) VALUES (?)", json!(["Complex"])),
                st("INSERT INTO fields (venue_id, name) VALUES (?, ?)", json!([{"$ref": 0}, "1"])),
                st("INSERT INTO fields (venue_id, name) VALUES (?, ?)", json!([{"$ref": 0}, "2"])),
            ],
        )
        .await
        .unwrap();
        let n: i64 = sqlx::query_scalar("SELECT count(*) FROM fields WHERE venue_id = ?")
            .bind(r[0].last_insert_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, 2);
    }

    #[tokio::test]
    async fn values_keep_their_types() {
        let pool = test_pool().await;
        let sql = "INSERT INTO assigners (name, issues_1099, notes) VALUES (?, ?, ?)";
        run_batch(&pool, vec![st(sql, json!(["A", true, null]))]).await.unwrap();
        let (flag, notes): (i64, Option<String>) =
            sqlx::query_as("SELECT issues_1099, notes FROM assigners").fetch_one(&pool).await.unwrap();
        assert_eq!((flag, notes), (1, None));

        let big: i64 = 1_798_000_000_123;
        let sql =
            "INSERT INTO workouts (source, started_at, ended_at, distance_m, imported_at) VALUES ('fit', ?, ?, ?, 0)";
        run_batch(&pool, vec![st(sql, json!([big, big, 9123.5]))]).await.unwrap();
        let row: (i64, f64) =
            sqlx::query_as("SELECT started_at, distance_m FROM workouts").fetch_one(&pool).await.unwrap();
        assert_eq!(row, (big, 9123.5));
    }

    #[tokio::test]
    async fn bad_params_are_named_and_nothing_is_kept() {
        let pool = test_pool().await;
        for bad in [json!([[1, 2]]), json!([{"$ref": 5}]), json!([{"x": 1}])] {
            let err = run_batch(
                &pool,
                vec![
                    st("INSERT INTO tags (name) VALUES ('Temp')", json!([])),
                    st("INSERT INTO tags (name) VALUES (?)", bad),
                ],
            )
            .await
            .unwrap_err();
            assert!(err.starts_with("statement 1, param 0:"), "{err}");
        }
        let n: i64 =
            sqlx::query_scalar("SELECT count(*) FROM tags WHERE name = 'Temp'").fetch_one(&pool).await.unwrap();
        assert_eq!(n, 0);
    }

    #[tokio::test]
    async fn ref_to_a_statement_that_changed_nothing_is_refused() {
        let pool = test_pool().await;
        for first in ["UPDATE tags SET color = NULL WHERE id = 999", "UPDATE tags SET color = NULL"] {
            let child = st("INSERT INTO fields (venue_id, name) VALUES (?, ?)", json!([{"$ref": 0}, "A"]));
            let err = run_batch(&pool, vec![st(first, json!([])), child]).await.unwrap_err();
            assert_eq!(err, "statement 1, param 0: $ref names a statement that added no row");
        }
    }
}
