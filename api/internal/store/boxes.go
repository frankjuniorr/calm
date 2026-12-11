package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/oklog/ulid/v2"
)

// Box is a slipcase or set that holds books. The books are items pointing to it by name.
type Box struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Kind      string    `json:"kind"` // box | colecao | estojo
	Publisher string    `json:"publisher"`
	Year      int       `json:"year"`
	Authors   []string  `json:"authors"`
	Notes     string    `json:"notes"`
	SpinePath string    `json:"-"`
	FrontPath string    `json:"-"`
	BackPath  string    `json:"-"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"-"`
}

// BoxSides are the pictures a box can have.
var BoxSides = map[string]string{"spine": "spine_path", "front": "front_path", "back": "back_path"}

const boxCols = "id, name, kind, publisher, year, authors, notes, spine_path, front_path, back_path, created_at, updated_at"

func scanBox(r scanner) (*Box, error) {
	var b Box
	var authors, created, updated string
	if err := r.Scan(&b.ID, &b.Name, &b.Kind, &b.Publisher, &b.Year, &authors, &b.Notes, &b.SpinePath, &b.FrontPath, &b.BackPath, &created, &updated); err != nil {
		return nil, err
	}
	b.Authors = []string{}
	if err := json.Unmarshal([]byte(authors), &b.Authors); err != nil {
		return nil, err
	}
	b.CreatedAt, _ = time.Parse(time.RFC3339Nano, created)
	b.UpdatedAt, _ = time.Parse(time.RFC3339Nano, updated)
	return &b, nil
}

func (s *Store) ListBoxes(ctx context.Context) ([]Box, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+boxCols+" FROM boxes ORDER BY name COLLATE NOCASE")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Box{}
	for rows.Next() {
		b, err := scanBox(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *b)
	}
	return out, rows.Err()
}

func (s *Store) Box(ctx context.Context, id string) (*Box, error) {
	b, err := scanBox(s.db.QueryRowContext(ctx, "SELECT "+boxCols+" FROM boxes WHERE id=?", id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return b, err
}

func (s *Store) BoxByName(ctx context.Context, name string) (*Box, error) {
	b, err := scanBox(s.db.QueryRowContext(ctx, "SELECT "+boxCols+" FROM boxes WHERE name=?", name))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return b, err
}

func boxValues(b Box) []any {
	if b.Kind == "" {
		b.Kind = "box"
	}
	if b.Authors == nil {
		b.Authors = []string{}
	}
	authors, _ := json.Marshal(b.Authors) // a string slice always marshals
	return []any{b.Name, b.Kind, b.Publisher, b.Year, string(authors), b.Notes, time.Now().UTC().Format(time.RFC3339Nano)}
}

func (s *Store) CreateBox(ctx context.Context, b Box) (*Box, error) {
	id := ulid.Make().String()
	v := boxValues(b)
	_, err := s.db.ExecContext(ctx, "INSERT INTO boxes (name, kind, publisher, year, authors, notes, updated_at, id, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
		append(v, id, v[len(v)-1])...)
	if isUnique(err) {
		return nil, ErrDuplicate
	}
	if err != nil {
		return nil, err
	}
	return s.Box(ctx, id)
}

// UpdateBox changes the data of a box (not its pictures). Books must be renamed by the caller.
func (s *Store) UpdateBox(ctx context.Context, id string, b Box) (*Box, error) {
	res, err := s.db.ExecContext(ctx, "UPDATE boxes SET name=?, kind=?, publisher=?, year=?, authors=?, notes=?, updated_at=? WHERE id=?",
		append(boxValues(b), id)...)
	if isUnique(err) {
		return nil, ErrDuplicate
	}
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, ErrNotFound
	}
	return s.Box(ctx, id)
}

func (s *Store) DeleteBox(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM boxes WHERE id=?", id)
	return err
}

func (s *Store) SetBoxImage(ctx context.Context, id, side, path string) error {
	col, ok := BoxSides[side]
	if !ok {
		return fmt.Errorf("unknown box side %q", side)
	}
	_, err := s.db.ExecContext(ctx, "UPDATE boxes SET "+col+"=?, updated_at=? WHERE id=?", path, time.Now().UTC().Format(time.RFC3339Nano), id) //nolint:gosec // G202: column from a whitelist
	return err
}
