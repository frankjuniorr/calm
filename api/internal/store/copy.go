package store

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
)

// copyTables lists every table, parents before children (spotify_links references items).
var copyTables = []string{"items", "settings", "stores", "labels", "authors", "artists", "options", "spotify_links", "boxes"}

// TableCount is how many rows of a table were copied.
type TableCount struct {
	Table string
	Rows  int
}

// CopyTo copies every row of a SQLite store into an empty PostgreSQL one, in a single transaction
// that is only committed when the row counts of all tables match.
func (s *Store) CopyTo(ctx context.Context, dst *Store) ([]TableCount, error) {
	if s.db.pg || !dst.db.pg {
		return nil, errors.New("a cópia é sempre de SQLite para PostgreSQL")
	}
	tx, err := dst.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }() // no-op after commit
	count := func(table string) (n int, err error) {
		err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM "+table).Scan(&n) //nolint:gosec // G202: fixed table names
		return n, err
	}
	for _, t := range copyTables {
		if n, err := count(t); err != nil {
			return nil, err
		} else if n > 0 {
			return nil, fmt.Errorf("o banco de destino não está vazio (tabela %s tem %d linhas)", t, n)
		}
	}
	var out []TableCount
	for _, t := range copyTables {
		n, err := s.copyTable(ctx, tx, t)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", t, err)
		}
		got, err := count(t)
		if err != nil {
			return nil, err
		}
		if got != n {
			return nil, fmt.Errorf("%s: %d linhas na origem e %d no destino", t, n, got)
		}
		out = append(out, TableCount{Table: t, Rows: n})
	}
	return out, tx.Commit()
}

func (s *Store) copyTable(ctx context.Context, tx txn, table string) (int, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT * FROM "+table) //nolint:gosec // G202: fixed table names
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	cols, err := rows.Columns()
	if err != nil {
		return 0, err
	}
	//nolint:gosec // G201: table and column names come from our own schema
	insert := fmt.Sprintf("INSERT INTO %s (%s) VALUES (%s)", table, strings.Join(cols, ","), strings.TrimSuffix(strings.Repeat("?,", len(cols)), ","))
	boolean := -1 // SQLite keeps it as 0/1
	if table == "spotify_links" {
		boolean = slices.Index(cols, "manual")
	}
	n := 0
	for rows.Next() {
		values := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range values {
			ptrs[i] = &values[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return 0, err
		}
		if boolean >= 0 {
			values[boolean] = values[boolean] != int64(0)
		}
		if _, err := tx.ExecContext(ctx, insert, values...); err != nil {
			return 0, err
		}
		n++
	}
	return n, rows.Err()
}
