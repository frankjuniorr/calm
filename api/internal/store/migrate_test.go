package store

import (
	"database/sql"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func openRaw(t *testing.T, path string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func scalar(t *testing.T, db *sql.DB, query string) (out string) {
	t.Helper()
	if err := db.QueryRow(query).Scan(&out); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return out
}

func backups(t *testing.T, path string) int {
	t.Helper()
	m, err := filepath.Glob(path + ".*.bak")
	if err != nil {
		t.Fatal(err)
	}
	return len(m)
}

func TestMigrateNewDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calm.db")
	for range 2 { // second open has nothing to do
		st, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		if got := scalar(t, st.db.DB, "PRAGMA user_version"); got != "4" {
			t.Fatalf("version %s", got)
		}
		_ = st.Close()
	}
	if n := backups(t, path); n != 0 {
		t.Fatalf("%d backups of an empty database", n)
	}
}

func TestMigrateUnversionedDatabase(t *testing.T) {
	cases := []struct {
		name, flag, price, kind string
	}{
		{"gifts not yet migrated", "", "0", "amigo"},
		{"gifts already migrated", "INSERT INTO settings VALUES ('migrated_gifts_v1','1');", "none", "loja"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "calm.db")
			old := openRaw(t, path)
			// first release: stores without the later columns, no user_version
			if _, err := old.Exec(`
				CREATE TABLE items (id TEXT PRIMARY KEY, collection TEXT NOT NULL, title TEXT NOT NULL, purchase_date TEXT, price REAL,
					store TEXT, notes TEXT, image_url TEXT, image_path TEXT, attributes TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
				CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
				CREATE TABLE stores (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT NOT NULL DEFAULT '',
					address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', instagram TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
				INSERT INTO items (id, collection, title, store, created_at, updated_at) VALUES ('1','vinyl','Blue Song','Some Shop','x','x');
				INSERT INTO stores (id, name, created_at) VALUES ('s','Some Shop','x');` + tc.flag); err != nil {
				t.Fatal(err)
			}
			_ = old.Close()

			st, err := Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer st.Close()
			if got := scalar(t, st.db.DB, "SELECT COALESCE(CAST(CAST(price AS INTEGER) AS TEXT), 'none') FROM items"); got != tc.price {
				t.Errorf("price %s, want %s", got, tc.price)
			}
			if got := scalar(t, st.db.DB, "SELECT kind FROM stores"); got != tc.kind {
				t.Errorf("kind %s, want %s", got, tc.kind)
			}
			scalar(t, st.db.DB, "SELECT COUNT(spine_path) FROM items")
			if n := backups(t, path); n != 1 {
				t.Errorf("%d backups", n)
			}
		})
	}
}

func TestMigrateFailureKeepsVersion(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calm.db")
	db := openRaw(t, path)
	files := fstest.MapFS{
		"0001_a.sql": {Data: []byte("CREATE TABLE a (x);")},
		"0002_b.sql": {Data: []byte("CREATE TABLE b (x); INSERT INTO missing VALUES (1);")},
	}
	if err := migrateFrom(db, path, files); err == nil {
		t.Fatal("want error")
	}
	if got := scalar(t, db, "PRAGMA user_version"); got != "1" {
		t.Fatalf("version %s", got)
	}
	if got := scalar(t, db, "SELECT COUNT(*) FROM sqlite_master WHERE name='b'"); got != "0" {
		t.Fatal("half applied migration")
	}
}

func TestMigrateRefusesNewerDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "calm.db")
	db := openRaw(t, path)
	if _, err := db.Exec("PRAGMA user_version = 99"); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()
	if st, err := Open(path); err == nil {
		_ = st.Close()
		t.Fatal("want error")
	}
}
