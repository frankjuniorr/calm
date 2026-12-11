package store

import (
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"log/slog"
	"time"
)

// Schema changes are numbered SQL files (migrations/NNNN_name.sql) and the version of a database is
// kept in PRAGMA user_version. A released file is never edited: add the next number instead.
// There are no down migrations; to roll back, restore the backup taken before applying.
//
//go:embed migrations/*.sql
var migrationFiles embed.FS

// migrate brings the database up to date. Each file runs in its own transaction together with the
// version bump, so a failure leaves the database at the previous version.
func migrate(db *sql.DB, path string) error {
	sub, err := fs.Sub(migrationFiles, "migrations")
	if err != nil {
		return err
	}
	return migrateFrom(db, path, sub)
}

func migrateFrom(db *sql.DB, path string, files fs.FS) error {
	names, err := fs.Glob(files, "*.sql") // sorted
	if err != nil {
		return err
	}
	for i, name := range names {
		var n int
		if _, err := fmt.Sscanf(name, "%d_", &n); err != nil || n != i+1 {
			return fmt.Errorf("%s: migrations must be numbered 1, 2, 3... without gaps", name)
		}
	}
	var version, tables int
	if err := db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version > len(names) {
		return fmt.Errorf("o banco está na versão %d e este binário só conhece até a %d: use uma versão mais nova do CALM", version, len(names))
	}
	if version == len(names) {
		return nil
	}
	if err := db.QueryRow("SELECT COUNT(*) FROM sqlite_master WHERE type='table'").Scan(&tables); err != nil {
		return err
	}
	if tables > 0 { // nothing to lose in a new database
		backup := fmt.Sprintf("%s.v%d-%s.bak", path, version, time.Now().UTC().Format("20060102T150405.000"))
		if _, err := db.Exec("VACUUM INTO ?", backup); err != nil {
			return fmt.Errorf("backup antes de migrar: %w", err)
		}
		slog.Info("database backup before migrating", "file", backup)
	}
	for n := version + 1; n <= len(names); n++ {
		if err := apply(db, files, names[n-1], n); err != nil {
			return fmt.Errorf("%s: %w", names[n-1], err)
		}
		slog.Info("database migrated", "version", n, "file", names[n-1])
	}
	return nil
}

func apply(db *sql.DB, files fs.FS, name string, n int) error {
	query, err := fs.ReadFile(files, name)
	if err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }() // no-op after commit
	if n == 1 {
		if err := adoptUnversioned(tx); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(string(query)); err != nil {
		return err
	}
	if _, err := tx.Exec(fmt.Sprintf("PRAGMA user_version = %d", n)); err != nil {
		return err
	}
	return tx.Commit()
}

// adoptUnversioned completes tables created by releases that predate versioning: they may lack
// columns of the baseline, which CREATE TABLE IF NOT EXISTS does not add (SQLite has no
// ADD COLUMN IF NOT EXISTS, hence Go).
func adoptUnversioned(tx *sql.Tx) error {
	for _, c := range []struct{ table, column, def string }{
		{"stores", "kind", "TEXT NOT NULL DEFAULT 'loja'"},
		{"stores", "owner", "TEXT NOT NULL DEFAULT ''"},
		{"stores", "notes", "TEXT NOT NULL DEFAULT ''"},
		{"stores", "image_path", "TEXT NOT NULL DEFAULT ''"},
		{"labels", "image_path", "TEXT NOT NULL DEFAULT ''"},
		{"labels", "discogs_id", "INTEGER NOT NULL DEFAULT 0"},
	} {
		var columns, found int
		if err := tx.QueryRow("SELECT COUNT(*), COALESCE(SUM(name = ?), 0) FROM pragma_table_info(?)", c.column, c.table).Scan(&columns, &found); err != nil {
			return err
		}
		if columns == 0 || found > 0 { // table not there yet, or already complete
			continue
		}
		if _, err := tx.Exec("ALTER TABLE " + c.table + " ADD COLUMN " + c.column + " " + c.def); err != nil {
			return err
		}
	}
	return nil
}
