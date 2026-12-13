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

// People registries: book authors and vinyl artists share the same shape
// (name, country, photo) and differ only in table, collection and field.
type People struct {
	Table      string // registry table
	Collection string // collection whose items reference the names
	Field      string // multi field holding the names
	Noun       [2]string
}

var (
	Authors = People{Table: "authors", Collection: "book", Field: "authors", Noun: [2]string{"livro", "livros"}}
	Artists = People{Table: "artists", Collection: "vinyl", Field: "artists", Noun: [2]string{"disco", "discos"}}
)

// PeopleByKind maps the API name (= table) to the registry.
func PeopleByKind(kind string) (People, bool) {
	switch kind {
	case Authors.Table:
		return Authors, true
	case Artists.Table:
		return Artists, true
	}
	return People{}, false
}

type Person struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Country string `json:"country"`
	Image   string `json:"image"`
	Items   int    `json:"items"`
}

// count of items whose names list contains the person (table and field are fixed identifiers, not user input)
func (p People) itemsExpr() string {
	return fmt.Sprintf(`(SELECT COUNT(*) FROM items i, json_each(i.attributes,'$.%s') a
	WHERE i.collection='%s' AND a.value = p.name COLLATE NOCASE)`, p.Field, p.Collection)
}

func (s *Store) ListPeople(ctx context.Context, p People) ([]Person, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT p.id, p.name, p.country, p.image_path, `+p.itemsExpr()+`
		FROM `+p.Table+` p ORDER BY p.name COLLATE NOCASE`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Person{}
	for rows.Next() {
		var x Person
		if err := rows.Scan(&x.ID, &x.Name, &x.Country, &x.Image, &x.Items); err != nil {
			return nil, err
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

func (s *Store) PersonByID(ctx context.Context, p People, id string) (*Person, error) {
	var x Person
	err := s.db.QueryRowContext(ctx, `SELECT p.id, p.name, p.country, p.image_path, `+p.itemsExpr()+`
		FROM `+p.Table+` p WHERE p.id=?`, id).Scan(&x.ID, &x.Name, &x.Country, &x.Image, &x.Items)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &x, err
}

func (s *Store) CreatePerson(ctx context.Context, p People, x Person) (*Person, error) {
	x.ID = ulid.Make().String()
	_, err := s.db.ExecContext(ctx, "INSERT INTO "+p.Table+" (id,name,country,created_at) VALUES (?,?,?,?)", x.ID, x.Name, x.Country, time.Now().UTC().Format(time.RFC3339))
	if isUnique(err) {
		return nil, ErrDuplicate
	}
	return &x, err
}

// UpdatePerson changes the entry and returns the previous name (items must be renamed by the caller).
func (s *Store) UpdatePerson(ctx context.Context, p People, id string, x Person) (old string, err error) {
	if err = s.db.QueryRowContext(ctx, "SELECT name FROM "+p.Table+" WHERE id=?", id).Scan(&old); errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	} else if err != nil {
		return "", err
	}
	if _, err = s.db.ExecContext(ctx, "UPDATE "+p.Table+" SET name=?, country=? WHERE id=?", x.Name, x.Country, id); isUnique(err) {
		return "", ErrDuplicate
	}
	return old, err
}

func (s *Store) DeletePerson(ctx context.Context, p People, id string) error {
	x, err := s.PersonByID(ctx, p, id)
	if err != nil {
		return err
	}
	if x.Items > 0 {
		noun := p.Noun[1]
		if x.Items == 1 {
			noun = p.Noun[0]
		}
		return fmt.Errorf("%w (%d %s)", ErrInUse, x.Items, noun)
	}
	_, err = s.db.ExecContext(ctx, "DELETE FROM "+p.Table+" WHERE id=?", id)
	return err
}

// EnsurePeople registers the names that are not in the registry yet (no-op for known ones).
func (s *Store) EnsurePeople(ctx context.Context, p People, names []string) error {
	now := time.Now().UTC().Format(time.RFC3339)
	for _, n := range names {
		if n = strings.TrimSpace(n); n != "" {
			if _, err := s.db.ExecContext(ctx, "INSERT INTO "+p.Table+" (id,name,created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING", ulid.Make().String(), n, now); err != nil {
				return err
			}
		}
	}
	return nil
}

// SeedPeople registers every name already used by an item.
func (s *Store) SeedPeople(ctx context.Context, p People) error {
	return s.EnsurePeople(ctx, p, s.DistinctValues(ctx, p.Collection, p.Field, false))
}
