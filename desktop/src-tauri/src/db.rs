use tauri_plugin_sql::{Migration, MigrationKind};

/// Must match `DB_URL` in `src/db/tauriDb.ts`.
pub const DB_URL: &str = "sqlite:addedtime.db";

const INIT_SQL: &str = include_str!("../migrations/0001_init.sql");

/// Applied migrations are checksummed: never edit one that has shipped, add the next.
pub fn migrations() -> Vec<Migration> {
    vec![Migration { version: 1, description: "init", sql: INIT_SQL, kind: MigrationKind::Up }]
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::{SqlitePool, sqlite::SqlitePoolOptions};

    /// The real schema, in memory. One connection, because each in-memory
    /// connection is its own database.
    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::raw_sql(INIT_SQL).execute(&pool).await.unwrap();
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
}
