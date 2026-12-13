// Package store persists items in SQLite (default) or PostgreSQL.
package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"calm/api/internal/collections"

	"github.com/oklog/ulid/v2"
	_ "modernc.org/sqlite"
)

var ErrNotFound = errors.New("not found")

type Store struct{ db conn }

type Item struct {
	ID         string         `json:"id"`
	Collection string         `json:"collection"`
	Data       map[string]any `json:"data"`
	ImagePath  string         `json:"-"`
	SpinePath  string         `json:"-"` // photo of a book spine, shown on the shelf
	BackPath   string         `json:"-"` // photo of a book back cover
	CreatedAt  time.Time      `json:"created_at"`
	UpdatedAt  time.Time      `json:"updated_at"`
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // SQLite: single writer, keeps things simple and safe
	if err := migrate(db, path); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return &Store{db: conn{DB: db}}, nil
}

func (s *Store) Close() error { return s.db.Close() }

// Ping is used by the health check.
func (s *Store) Ping(ctx context.Context) error { return s.db.PingContext(ctx) }

const cols = "id, collection, title, purchase_date, price, store, notes, image_url, image_path, spine_path, back_path, attributes, created_at, updated_at"

type scanner interface{ Scan(...any) error }

func scan(r scanner) (*Item, error) {
	var (
		it                                             Item
		title                                          string
		pd, store, notes, imgURL, imgPath, spine, back sql.NullString
		price                                          sql.NullFloat64
		attrs, created, updated                        string
	)
	if err := r.Scan(&it.ID, &it.Collection, &title, &pd, &price, &store, &notes, &imgURL, &imgPath, &spine, &back, &attrs, &created, &updated); err != nil {
		return nil, err
	}
	it.Data = map[string]any{}
	if err := json.Unmarshal([]byte(attrs), &it.Data); err != nil {
		return nil, err
	}
	it.Data["title"] = title
	set := func(k string, v sql.NullString) {
		if v.Valid && v.String != "" {
			it.Data[k] = v.String
		}
	}
	set("purchase_date", pd)
	set("store", store)
	set("notes", notes)
	set("image_url", imgURL)
	if price.Valid {
		it.Data["price"] = price.Float64
	}
	it.ImagePath, it.SpinePath, it.BackPath = imgPath.String, spine.String, back.String
	it.CreatedAt, _ = time.Parse(time.RFC3339Nano, created)
	it.UpdatedAt, _ = time.Parse(time.RFC3339Nano, updated)
	return &it, nil
}

// split separates core columns from JSON attributes.
func split(data map[string]any) (core map[string]any, attrs string, err error) {
	core = map[string]any{}
	rest := map[string]any{}
	for k, v := range data {
		if collections.IsCore(k) {
			core[k] = v
		} else {
			rest[k] = v
		}
	}
	b, err := json.Marshal(rest)
	return core, string(b), err
}

func str(m map[string]any, k string) any {
	if v, ok := m[k].(string); ok && v != "" {
		return v
	}
	return nil
}

func (s *Store) insert(ctx context.Context, x interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, c *collections.Collection, data map[string]any, created time.Time) (*Item, error) {
	core, attrs, err := split(data)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	if created.IsZero() {
		created = now
	}
	id := ulid.Make().String()
	var price any
	if p, ok := core["price"].(float64); ok {
		price = p
	}
	_, err = x.ExecContext(ctx, `INSERT INTO items (id, collection, title, purchase_date, price, store, notes, image_url, attributes, created_at, updated_at)
		VALUES (?,?,?,?,?,?,?,?,?,?,?)`, id, c.Key, core["title"], str(core, "purchase_date"), price, str(core, "store"),
		str(core, "notes"), str(core, "image_url"), attrs, created.Format(time.RFC3339Nano), now.Format(time.RFC3339Nano))
	if err != nil {
		return nil, err
	}
	return &Item{ID: id, Collection: c.Key, Data: data, CreatedAt: created, UpdatedAt: now}, nil
}

func (s *Store) Create(ctx context.Context, c *collections.Collection, data map[string]any) (*Item, error) {
	return s.insert(ctx, s.db, c, data, time.Time{})
}

// CreateMany inserts all items in a single transaction.
func (s *Store) CreateMany(ctx context.Context, c *collections.Collection, rows []map[string]any) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, r := range rows {
		if _, err := s.insert(ctx, tx, c, r, time.Time{}); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) Get(ctx context.Context, collection, id string) (*Item, error) {
	it, err := scan(s.db.QueryRowContext(ctx, "SELECT "+cols+" FROM items WHERE id=? AND collection=?", id, collection))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return it, err
}

// Update replaces all data of the item (image is kept).
func (s *Store) Update(ctx context.Context, c *collections.Collection, id string, data map[string]any) (*Item, error) {
	core, attrs, err := split(data)
	if err != nil {
		return nil, err
	}
	var price any
	if p, ok := core["price"].(float64); ok {
		price = p
	}
	res, err := s.db.ExecContext(ctx, `UPDATE items SET title=?, purchase_date=?, price=?, store=?, notes=?, image_url=?, attributes=?, updated_at=?
		WHERE id=? AND collection=?`, core["title"], str(core, "purchase_date"), price, str(core, "store"), str(core, "notes"),
		str(core, "image_url"), attrs, time.Now().UTC().Format(time.RFC3339Nano), id, c.Key)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, c.Key, id)
}

// Delete removes the item and returns what it was, so its pictures can be removed.
func (s *Store) Delete(ctx context.Context, collection, id string) (*Item, error) {
	it, err := s.Get(ctx, collection, id)
	if err != nil {
		return nil, err
	}
	_, err = s.db.ExecContext(ctx, "DELETE FROM items WHERE id=?", id)
	return it, err
}

// ImageNameTaken reports whether another item already uses orig/<base>.<any extension>.
func (s *Store) ImageNameTaken(ctx context.Context, base, exceptID string) bool {
	var n int
	_ = s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM items WHERE id != ? AND (image_path = ? OR image_path LIKE ?)",
		exceptID, "orig/"+base, "orig/"+base+".%").Scan(&n)
	return n > 0
}

func (s *Store) SetImagePath(ctx context.Context, id, path string) error {
	_, err := s.db.ExecContext(ctx, "UPDATE items SET image_path=?, updated_at=? WHERE id=?",
		sql.NullString{String: path, Valid: path != ""}, time.Now().UTC().Format(time.RFC3339Nano), id)
	return err
}

func (s *Store) SetSpinePath(ctx context.Context, id, path string) error {
	return s.setPicture(ctx, "UPDATE items SET spine_path=?, updated_at=? WHERE id=?", id, path)
}

func (s *Store) SetBackPath(ctx context.Context, id, path string) error {
	return s.setPicture(ctx, "UPDATE items SET back_path=?, updated_at=? WHERE id=?", id, path)
}

func (s *Store) setPicture(ctx context.Context, query, id, path string) error {
	_, err := s.db.ExecContext(ctx, query, sql.NullString{String: path, Valid: path != ""}, time.Now().UTC().Format(time.RFC3339Nano), id)
	return err
}

// ---- listing ----

type ListParams struct {
	Collection *collections.Collection
	Q          string
	Filters    map[string]string
	Pending    string // "1": no purchase date yet (not physically owned); "0": already in hand
	Cover      string // "0": without cover; "1": with cover
	Gift       string // "1": price is zero; "0": paid
	Spine      string // "0": without spine photo; "1": with it
	Spotify    string // "1": album found on Spotify; "0": checked and not found
	Sort       string // field key, prefix "-" for descending
	Page       int
	PerPage    int
}

func orderExpr(c *collections.Collection, sort string, pg bool) string {
	dir := "ASC"
	if strings.HasPrefix(sort, "-") {
		dir, sort = "DESC", sort[1:]
	}
	if sort == "created_at" {
		return "created_at " + dir
	}
	fl := c.Field(sort)
	if fl == nil {
		return "title COLLATE NOCASE ASC"
	}
	var e string
	switch {
	case collections.IsCore(fl.Key):
		e = fl.Key
	default:
		e = fmt.Sprintf("json_extract(attributes, '$.%s')", fl.Key) // key comes from the schema, never from the user
		if pg && fl.Type == collections.Number {                    // PostgreSQL extracts text
			e = "CAST(NULLIF(" + e + ", '') AS NUMERIC)"
		}
	}
	if fl.Type == collections.Text || fl.Type == collections.Multi || fl.Key == "title" {
		e += " COLLATE NOCASE"
	}
	// NULLs last regardless of direction
	return fmt.Sprintf("(%s IS NULL), %s %s, title COLLATE NOCASE", e, e, dir)
}

func (s *Store) List(ctx context.Context, p ListParams) ([]*Item, int, error) {
	where := []string{"collection = ?"}
	args := []any{p.Collection.Key}
	if q := strings.TrimSpace(p.Q); q != "" {
		like := "%" + Fold(q) + "%"
		where = append(where, "(unaccent(title) LIKE ? OR unaccent(store) LIKE ? OR unaccent(notes) LIKE ? OR EXISTS (SELECT 1 FROM json_tree(attributes) WHERE type='text' AND unaccent(value) LIKE ?))")
		args = append(args, like, like, like, like)
	}
	switch p.Pending {
	case "1":
		where = append(where, "(purchase_date IS NULL OR purchase_date = '')")
	case "0":
		where = append(where, "(purchase_date IS NOT NULL AND purchase_date != '')")
	}
	switch p.Cover {
	case "0":
		where = append(where, "(image_path IS NULL OR image_path = '') AND (image_url IS NULL OR image_url = '')")
	case "1":
		where = append(where, "((image_path IS NOT NULL AND image_path != '') OR (image_url IS NOT NULL AND image_url != ''))")
	}
	switch p.Spine {
	case "0":
		where = append(where, "(spine_path IS NULL OR spine_path = '')")
	case "1":
		where = append(where, "spine_path != ''")
	}
	switch p.Gift {
	case "1":
		where = append(where, "price = 0")
	case "0":
		where = append(where, "(price IS NULL OR price > 0)")
	}
	if p.Spotify == "0" || p.Spotify == "1" {
		op := "="
		if p.Spotify == "1" {
			op = "!="
		}
		where = append(where, "EXISTS (SELECT 1 FROM spotify_links l WHERE l.item_id = items.id AND l.album_id "+op+" '')")
	}
	for k, v := range p.Filters {
		fl := p.Collection.Field(k)
		if fl == nil || v == "" {
			continue
		}
		if collections.IsCore(k) {
			where = append(where, k+" = ?")
		} else {
			where = append(where, fmt.Sprintf("EXISTS (SELECT 1 FROM json_each(attributes, '$.%s') WHERE value = ?)", k))
		}
		if fl.Type == collections.Bool {
			n := 0
			if v == "true" || v == "1" {
				n = 1
			}
			if s.db.pg { // the extracted value is text there
				args = append(args, strconv.Itoa(n))
			} else {
				args = append(args, n)
			}
		} else {
			args = append(args, v)
		}
	}
	w := strings.Join(where, " AND ")
	var total int
	if err := s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM items WHERE "+w, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	if p.PerPage <= 0 || p.PerPage > 1000 {
		p.PerPage = 50
	}
	if p.Page < 1 {
		p.Page = 1
	}
	//nolint:gosec // G201: cols/where/order are built from whitelisted schema identifiers; values are bound args
	q := fmt.Sprintf("SELECT %s FROM items WHERE %s ORDER BY %s LIMIT ? OFFSET ?", cols, w, orderExpr(p.Collection, p.Sort, s.db.pg))
	rows, err := s.db.QueryContext(ctx, q, append(args, p.PerPage, (p.Page-1)*p.PerPage)...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var out []*Item
	for rows.Next() {
		it, err := scan(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, it)
	}
	return out, total, rows.Err()
}

// All returns every item of a collection (for export and duplicate detection).
func (s *Store) All(ctx context.Context, c *collections.Collection) ([]*Item, error) {
	items, _, err := s.listAll(ctx, c)
	return items, err
}

func (s *Store) listAll(ctx context.Context, c *collections.Collection) ([]*Item, int, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+cols+" FROM items WHERE collection=? ORDER BY title COLLATE NOCASE", c.Key)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	var out []*Item
	for rows.Next() {
		it, err := scan(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, it)
	}
	return out, len(out), rows.Err()
}

func (s *Store) Count(ctx context.Context, collection string) (n int, spent float64, err error) {
	err = s.db.QueryRowContext(ctx, "SELECT COUNT(*), COALESCE(SUM(price),0) FROM items WHERE collection=?", collection).Scan(&n, &spent)
	return
}

// ---- settings ----

func (s *Store) Setting(ctx context.Context, key string) string {
	var v string
	_ = s.db.QueryRowContext(ctx, "SELECT value FROM settings WHERE key=?", key).Scan(&v)
	return v
}

func (s *Store) SetSetting(ctx context.Context, key, value string) error {
	if value == "" {
		_, err := s.db.ExecContext(ctx, "DELETE FROM settings WHERE key=?", key)
		return err
	}
	_, err := s.db.ExecContext(ctx, "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, value)
	return err
}

// DistinctMulti lists every value used in a multi field (JSON array) of a collection.
func (s *Store) DistinctMulti(ctx context.Context, collection, field string) []string {
	rows, err := s.db.QueryContext(ctx, fmt.Sprintf("SELECT DISTINCT value FROM items, json_each(items.attributes, '$.%s') WHERE collection=?", field), collection)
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
