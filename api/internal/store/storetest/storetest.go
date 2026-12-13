// Package storetest opens the store the tests run against: SQLite by default, or PostgreSQL when
// CALM_TEST_DATABASE_URL is set, so the same suite covers both.
package storetest

import (
	"database/sql"
	"fmt"
	"hash/fnv"
	"net/url"
	"os"
	"path/filepath"
	"testing"

	"calm/api/internal/store"
)

// Open returns the store kept "in" dir: opening the same dir again finds the same data.
func Open(t testing.TB, dir string) (*store.Store, error) {
	t.Helper()
	base := os.Getenv("CALM_TEST_DATABASE_URL")
	if base == "" {
		return store.Open(filepath.Join(dir, "calm.db"))
	}
	// one schema per directory, so parallel tests do not see each other
	h := fnv.New64a()
	_, _ = h.Write([]byte(dir))
	schema := fmt.Sprintf("t%x", h.Sum64())
	admin, err := sql.Open("pgx", base)
	if err != nil {
		return nil, err
	}
	t.Cleanup(func() {
		_, _ = admin.Exec("DROP SCHEMA IF EXISTS " + schema + " CASCADE")
		_ = admin.Close()
	})
	if _, err := admin.Exec("CREATE SCHEMA IF NOT EXISTS " + schema); err != nil {
		return nil, err
	}
	u, err := url.Parse(base)
	if err != nil {
		return nil, err
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	return store.OpenPostgres(u.String())
}
