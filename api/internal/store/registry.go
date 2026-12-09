package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/oklog/ulid/v2"
)

var (
	ErrInUse     = errors.New("em uso por itens da coleção")
	ErrDuplicate = errors.New("já existe um registro com esse nome")
)

const registrySchema = `
CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '', instagram TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS labels (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, country TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS authors (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, country TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS artists (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, country TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS options (
  collection TEXT NOT NULL, field TEXT NOT NULL, value TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY (collection, field, value)
);
`

// migrateRegistry adds columns introduced after the first release (errors = already there).
func migrateRegistry(db *sql.DB) {
	for _, q := range []string{
		"ALTER TABLE stores ADD COLUMN kind TEXT NOT NULL DEFAULT 'loja'",
		"ALTER TABLE stores ADD COLUMN owner TEXT NOT NULL DEFAULT ''",
		"ALTER TABLE stores ADD COLUMN notes TEXT NOT NULL DEFAULT ''",
		"ALTER TABLE stores ADD COLUMN image_path TEXT NOT NULL DEFAULT ''",
		"ALTER TABLE labels ADD COLUMN image_path TEXT NOT NULL DEFAULT ''",
		"ALTER TABLE labels ADD COLUMN discogs_id INTEGER NOT NULL DEFAULT 0",
	} {
		_, _ = db.Exec(q)
	}
}

func isUnique(err error) bool { return err != nil && strings.Contains(err.Error(), "UNIQUE") }

// ---- stores ----

type Shop struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Phone     string `json:"phone"`
	Address   string `json:"address"`
	City      string `json:"city"`
	State     string `json:"state"`
	Instagram string `json:"instagram"`
	Kind      string `json:"kind"` // loja | amigo
	Owner     string `json:"owner"`
	Notes     string `json:"notes"`
	Image     string `json:"image"` // relative media path of the profile picture
	Items     int    `json:"items"`
}

func (s *Store) ListStores(ctx context.Context) ([]Shop, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT st.id, st.name, st.phone, st.address, st.city, st.state, st.instagram, st.kind, st.owner, st.notes, st.image_path,
		(SELECT COUNT(*) FROM items i WHERE i.collection='vinyl' AND i.store = st.name COLLATE NOCASE)
		FROM stores st ORDER BY st.name COLLATE NOCASE`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Shop{}
	for rows.Next() {
		var x Shop
		if err := rows.Scan(&x.ID, &x.Name, &x.Phone, &x.Address, &x.City, &x.State, &x.Instagram, &x.Kind, &x.Owner, &x.Notes, &x.Image, &x.Items); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func (s *Store) CreateStore(ctx context.Context, x Shop) (*Shop, error) {
	x.ID = ulid.Make().String()
	if x.Kind != "amigo" {
		x.Kind = "loja"
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO stores (id,name,phone,address,city,state,instagram,kind,owner,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
		x.ID, x.Name, x.Phone, x.Address, x.City, x.State, x.Instagram, x.Kind, x.Owner, x.Notes, time.Now().UTC().Format(time.RFC3339))
	if isUnique(err) {
		return nil, ErrDuplicate
	}
	return &x, err
}

func (s *Store) UpdateStore(ctx context.Context, id string, x Shop) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var old string
	if err := tx.QueryRowContext(ctx, "SELECT name FROM stores WHERE id=?", id).Scan(&old); errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	} else if err != nil {
		return err
	}
	if x.Kind != "amigo" {
		x.Kind = "loja"
	}
	if x.Kind == "amigo" {
		x.Owner = ""
	}
	if _, err := tx.ExecContext(ctx, `UPDATE stores SET name=?, phone=?, address=?, city=?, state=?, instagram=?, kind=?, owner=?, notes=? WHERE id=?`,
		x.Name, x.Phone, x.Address, x.City, x.State, x.Instagram, x.Kind, x.Owner, x.Notes, id); err != nil {
		if isUnique(err) {
			return ErrDuplicate
		}
		return err
	}
	if old != x.Name { // keep the items pointing at the renamed shop
		if _, err := tx.ExecContext(ctx, "UPDATE items SET store=? WHERE collection='vinyl' AND store = ? COLLATE NOCASE", x.Name, old); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) DeleteStore(ctx context.Context, id string) error {
	var n int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM items i JOIN stores st ON i.store = st.name COLLATE NOCASE WHERE st.id=? AND i.collection='vinyl'`, id).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return fmt.Errorf("%w (%d discos)", ErrInUse, n)
	}
	_, err := s.db.ExecContext(ctx, "DELETE FROM stores WHERE id=?", id)
	return err
}

// ---- labels ----

type Label struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Country string `json:"country"`
	Image   string `json:"image"`
	Items   int    `json:"items"`
}

func (s *Store) ListLabels(ctx context.Context) ([]Label, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT l.id, l.name, l.country, l.image_path,
		(SELECT COUNT(*) FROM items i WHERE i.collection='vinyl' AND json_extract(i.attributes,'$.label') = l.name COLLATE NOCASE)
		FROM labels l ORDER BY l.name COLLATE NOCASE`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Label{}
	for rows.Next() {
		var x Label
		if err := rows.Scan(&x.ID, &x.Name, &x.Country, &x.Image, &x.Items); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func (s *Store) LabelByName(ctx context.Context, name string) (*Label, error) {
	var x Label
	err := s.db.QueryRowContext(ctx, "SELECT id, name, country FROM labels WHERE name=? COLLATE NOCASE", name).Scan(&x.ID, &x.Name, &x.Country)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &x, err
}

func (s *Store) CreateLabel(ctx context.Context, x Label) (*Label, error) {
	x.ID = ulid.Make().String()
	_, err := s.db.ExecContext(ctx, "INSERT INTO labels (id,name,country,created_at) VALUES (?,?,?,?)", x.ID, x.Name, x.Country, time.Now().UTC().Format(time.RFC3339))
	if isUnique(err) {
		return nil, ErrDuplicate
	}
	return &x, err
}

// UpdateLabel changes the registry entry and returns the previous name (items must be re-derived by the caller).
func (s *Store) UpdateLabel(ctx context.Context, id string, x Label) (old string, err error) {
	if err = s.db.QueryRowContext(ctx, "SELECT name FROM labels WHERE id=?", id).Scan(&old); errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	} else if err != nil {
		return "", err
	}
	if _, err = s.db.ExecContext(ctx, "UPDATE labels SET name=?, country=? WHERE id=?", x.Name, x.Country, id); isUnique(err) {
		return "", ErrDuplicate
	}
	return old, err
}

func (s *Store) DeleteLabel(ctx context.Context, id string) error {
	var n int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM items i JOIN labels l ON json_extract(i.attributes,'$.label') = l.name COLLATE NOCASE WHERE l.id=? AND i.collection='vinyl'`, id).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return fmt.Errorf("%w (%d discos)", ErrInUse, n)
	}
	_, err := s.db.ExecContext(ctx, "DELETE FROM labels WHERE id=?", id)
	return err
}

// ---- pick lists (genres, tags, countries, publishers, ...) ----
// Every value offered by a select/multiselect field lives in the options table; nothing is hardcoded.

func (s *Store) Options(ctx context.Context, collection, field string) []string {
	rows, err := s.db.QueryContext(ctx, "SELECT value FROM options WHERE collection=? AND field=? ORDER BY value", collection, field)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var v string
		if rows.Scan(&v) == nil {
			out = append(out, v)
		}
	}
	return out
}

func (s *Store) AddOption(ctx context.Context, collection, field, value string) error {
	_, err := s.AddOptions(ctx, collection, field, []string{value})
	return err
}

// AddOptions registers values that are not in the list yet (case-insensitive) and returns how many were new.
func (s *Store) AddOptions(ctx context.Context, collection, field string, values []string) (int, error) {
	n := 0
	for _, v := range values {
		if v = strings.TrimSpace(v); v == "" {
			continue
		}
		r, err := s.db.ExecContext(ctx, "INSERT OR IGNORE INTO options (collection, field, value) VALUES (?,?,?)", collection, field, v)
		if err != nil {
			return n, err
		}
		if k, _ := r.RowsAffected(); k > 0 {
			n++
		}
	}
	return n, nil
}

// RenameOption renames a list entry (merging into `to` if it already exists). Items are rewritten by the caller.
func (s *Store) RenameOption(ctx context.Context, collection, field, from, to string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	r, err := tx.ExecContext(ctx, "DELETE FROM options WHERE collection=? AND field=? AND value=?", collection, field, from)
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	if _, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO options (collection, field, value) VALUES (?,?,?)", collection, field, to); err != nil {
		return err
	}
	return tx.Commit()
}

// SeedOptions registers every value already used by items in the given pick-list field (idempotent).
func (s *Store) SeedOptions(ctx context.Context, collection, field string, core bool) (int, error) {
	return s.AddOptions(ctx, collection, field, s.DistinctValues(ctx, collection, field, core))
}

func (s *Store) DeleteOption(ctx context.Context, collection, field, value string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM options WHERE collection=? AND field=? AND value=?", collection, field, value)
	return err
}

// UsageCounts returns how many items use each value of a field (single or multi).
func (s *Store) UsageCounts(ctx context.Context, collection, field string) map[string]int {
	out := map[string]int{}
	rows, err := s.db.QueryContext(ctx, fmt.Sprintf("SELECT value, COUNT(*) FROM items, json_each(items.attributes, '$.%s') WHERE collection=? GROUP BY value", field), collection)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var v string
		var n int
		if rows.Scan(&v, &n) == nil {
			out[v] = n
		}
	}
	return out
}

// DistinctValues lists the distinct values of any field (core column or attribute, single or multi).
func (s *Store) DistinctValues(ctx context.Context, collection, field string, core bool) []string {
	var q string
	if core {
		q = fmt.Sprintf("SELECT DISTINCT %s FROM items WHERE collection=? AND %s IS NOT NULL AND %s != ''", field, field, field)
	} else {
		q = fmt.Sprintf("SELECT DISTINCT value FROM items, json_each(items.attributes, '$.%s') WHERE collection=?", field)
	}
	rows, err := s.db.QueryContext(ctx, q, collection)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var v any
		if rows.Scan(&v) == nil && v != nil {
			out = append(out, fmt.Sprint(v))
		}
	}
	return out
}

// SeedRegistries fills the stores and labels registries from the data already stored (idempotent).
func (s *Store) SeedRegistries(ctx context.Context) error {
	now := time.Now().UTC().Format(time.RFC3339)
	for _, n := range s.DistinctValues(ctx, "vinyl", "store", true) {
		if n = strings.TrimSpace(n); n != "" {
			if _, err := s.db.ExecContext(ctx, "INSERT OR IGNORE INTO stores (id,name,created_at) VALUES (?,?,?)", ulid.Make().String(), n, now); err != nil {
				return err
			}
		}
	}
	// labels: the most common label_country among the items of each label
	_, err := s.db.ExecContext(ctx, `INSERT OR IGNORE INTO labels (id, name, country, created_at)
		SELECT lower(hex(randomblob(13))), lbl, COALESCE((
			SELECT json_extract(i2.attributes,'$.label_country') FROM items i2
			WHERE i2.collection='vinyl' AND json_extract(i2.attributes,'$.label') = t.lbl
			  AND json_extract(i2.attributes,'$.label_country') IS NOT NULL
			GROUP BY 1 ORDER BY COUNT(*) DESC LIMIT 1), ''), ?
		FROM (SELECT DISTINCT json_extract(attributes,'$.label') AS lbl FROM items WHERE collection='vinyl') t
		WHERE lbl IS NOT NULL AND lbl != ''`, now)
	return err
}

// SetImage stores the profile picture path of a store/label and returns the previous one.
func (s *Store) SetImage(ctx context.Context, table, id, path string) (old string, err error) {
	if table != "stores" && table != "labels" && table != Authors.Table && table != Artists.Table {
		return "", errors.New("tabela inválida")
	}
	if err = s.db.QueryRowContext(ctx, "SELECT image_path FROM "+table+" WHERE id=?", id).Scan(&old); errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	} else if err != nil {
		return "", err
	}
	_, err = s.db.ExecContext(ctx, "UPDATE "+table+" SET image_path=? WHERE id=?", path, id) //nolint:gosec // G202: table checked against a whitelist above
	return old, err
}

func (s *Store) StoreByID(ctx context.Context, id string) (*Shop, error) {
	all, err := s.ListStores(ctx)
	if err != nil {
		return nil, err
	}
	for i := range all {
		if all[i].ID == id {
			return &all[i], nil
		}
	}
	return nil, ErrNotFound
}

func (s *Store) LabelByID(ctx context.Context, id string) (*Label, error) {
	all, err := s.ListLabels(ctx)
	if err != nil {
		return nil, err
	}
	for i := range all {
		if all[i].ID == id {
			return &all[i], nil
		}
	}
	return nil, ErrNotFound
}

// MarkGiftGivers flags as "amigo" every registered store that appears on a zero-priced vinyl.
func (s *Store) MarkGiftGivers(ctx context.Context) (int64, error) {
	r, err := s.db.ExecContext(ctx, `UPDATE stores SET kind='amigo', owner='' WHERE kind != 'amigo' AND name COLLATE NOCASE IN
		(SELECT store FROM items WHERE collection='vinyl' AND price = 0 AND store IS NOT NULL AND store != '')`)
	if err != nil {
		return 0, err
	}
	return r.RowsAffected()
}

// BlankPricesToZero turns missing prices of vinyl into 0 (= gift). Returns how many rows changed.
func (s *Store) BlankPricesToZero(ctx context.Context) (int64, error) {
	r, err := s.db.ExecContext(ctx, "UPDATE items SET price = 0 WHERE collection='vinyl' AND price IS NULL")
	if err != nil {
		return 0, err
	}
	return r.RowsAffected()
}
