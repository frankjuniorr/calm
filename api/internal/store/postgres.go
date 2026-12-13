package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"log/slog"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // database/sql driver "pgx"
)

// PostgreSQL has its own migrations, numbered independently from the SQLite ones: every schema
// change needs a file in both directories. The version is kept in the schema_version table.
// Backups before upgrading are the operator's job (pg_dump).
//
//go:embed migrations/postgres/*.sql
var postgresFiles embed.FS

// migrationLock keeps two instances from migrating the same database at once.
const migrationLock = 0x43414c4d // "CALM"

// OpenPostgres connects to a PostgreSQL 16+ database (postgres://user:pass@host:5432/db).
func OpenPostgres(url string) (*Store, error) {
	db, err := sql.Open("pgx", url)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(8)
	db.SetConnMaxIdleTime(5 * time.Minute)
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if err := migratePostgres(ctx, db); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return &Store{db: conn{DB: db, pg: true}}, nil
}

// migratePostgres applies what is pending in a single transaction.
func migratePostgres(ctx context.Context, db *sql.DB) error {
	files, err := fs.Sub(postgresFiles, "migrations/postgres")
	if err != nil {
		return err
	}
	names, err := fs.Glob(files, "*.sql") // sorted
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }() // no-op after commit
	if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock($1)", migrationLock); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)"); err != nil {
		return err
	}
	var version int
	if err := tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(version), 0) FROM schema_version").Scan(&version); err != nil {
		return err
	}
	if version > len(names) {
		return fmt.Errorf("o banco está na versão %d e este binário só conhece até a %d: use uma versão mais nova do CALM", version, len(names))
	}
	for n := version + 1; n <= len(names); n++ {
		query, err := fs.ReadFile(files, names[n-1])
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, string(query)); err != nil {
			return fmt.Errorf("%s: %w", names[n-1], err)
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO schema_version (version) VALUES ($1)", n); err != nil {
			return err
		}
		slog.Info("database migrated", "version", n, "file", names[n-1])
	}
	return tx.Commit()
}
