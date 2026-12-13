package store

import (
	"context"
	"database/sql"
	"strconv"
	"strings"
)

// Queries are written once, with "?" placeholders, for both databases. The wrappers below turn
// them into $1, $2... for PostgreSQL. What SQLite has and PostgreSQL does not (the NOCASE
// collation, json_extract, json_each, json_tree, unaccent) is created by the PostgreSQL migrations.

type conn struct {
	*sql.DB
	pg bool
}

type txn struct {
	*sql.Tx
	pg bool
}

// rebind numbers the placeholders, leaving quoted text alone.
func rebind(query string) string {
	var b strings.Builder
	n, quoted := 0, false
	for _, r := range query {
		switch {
		case r == '\'':
			quoted = !quoted
		case r == '?' && !quoted:
			n++
			b.WriteString("$" + strconv.Itoa(n))
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

func dialect(pg bool, query string) string {
	if pg {
		return rebind(query)
	}
	return query
}

func (c conn) QueryContext(ctx context.Context, q string, args ...any) (*sql.Rows, error) {
	return c.DB.QueryContext(ctx, dialect(c.pg, q), args...)
}

func (c conn) QueryRowContext(ctx context.Context, q string, args ...any) *sql.Row {
	return c.DB.QueryRowContext(ctx, dialect(c.pg, q), args...)
}

func (c conn) ExecContext(ctx context.Context, q string, args ...any) (sql.Result, error) {
	return c.DB.ExecContext(ctx, dialect(c.pg, q), args...)
}

func (c conn) BeginTx(ctx context.Context, opts *sql.TxOptions) (txn, error) {
	tx, err := c.DB.BeginTx(ctx, opts)
	return txn{Tx: tx, pg: c.pg}, err
}

func (t txn) QueryRowContext(ctx context.Context, q string, args ...any) *sql.Row {
	return t.Tx.QueryRowContext(ctx, dialect(t.pg, q), args...)
}

func (t txn) ExecContext(ctx context.Context, q string, args ...any) (sql.Result, error) {
	return t.Tx.ExecContext(ctx, dialect(t.pg, q), args...)
}
