package store

import (
	"context"
	"strings"
	"time"

	"github.com/oklog/ulid/v2"
)

// Lists is the portable format of every registrable value (pick lists + registries).
// It is produced by Export and consumed by Import (`calm options export|import`).
// Import is idempotent: entries that already exist (case-insensitive) are skipped, never overwritten.
type Lists struct {
	Version int                            `json:"version"`
	Options map[string]map[string][]string `json:"options,omitempty"` // collection -> field -> values
	Stores  []StoreEntry                   `json:"stores,omitempty"`
	Labels  []NamedEntry                   `json:"labels,omitempty"`
	Authors []NamedEntry                   `json:"authors,omitempty"`
	Artists []NamedEntry                   `json:"artists,omitempty"`
}

type NamedEntry struct {
	Name    string `json:"name"`
	Country string `json:"country,omitempty"`
}

type StoreEntry struct {
	Name      string `json:"name"`
	Kind      string `json:"kind,omitempty"` // loja | amigo
	Owner     string `json:"owner,omitempty"`
	Phone     string `json:"phone,omitempty"`
	Address   string `json:"address,omitempty"`
	City      string `json:"city,omitempty"`
	State     string `json:"state,omitempty"`
	Instagram string `json:"instagram,omitempty"`
	Notes     string `json:"notes,omitempty"`
}

// ImportCounts tells, per section, how many entries were added and how many already existed.
type ImportCounts struct {
	Added   int `json:"added"`
	Skipped int `json:"skipped"`
}

type ImportResult struct {
	Options  ImportCounts `json:"options"`
	Stores   ImportCounts `json:"stores"`
	Labels   ImportCounts `json:"labels"`
	Authors  ImportCounts `json:"authors"`
	Artists  ImportCounts `json:"artists"`
	Warnings []string     `json:"warnings"`
}

// ExportLists dumps all pick lists and registries.
func (s *Store) ExportLists(ctx context.Context) (*Lists, error) {
	out := &Lists{Version: 1, Options: map[string]map[string][]string{}}
	rows, err := s.db.QueryContext(ctx, "SELECT collection, field, value FROM options ORDER BY collection, field, value COLLATE NOCASE")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var c, f, v string
		if err := rows.Scan(&c, &f, &v); err != nil {
			return nil, err
		}
		if out.Options[c] == nil {
			out.Options[c] = map[string][]string{}
		}
		out.Options[c][f] = append(out.Options[c][f], v)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	shops, err := s.ListStores(ctx)
	if err != nil {
		return nil, err
	}
	for _, x := range shops {
		out.Stores = append(out.Stores, StoreEntry{Name: x.Name, Kind: x.Kind, Owner: x.Owner, Phone: x.Phone, Address: x.Address,
			City: x.City, State: x.State, Instagram: x.Instagram, Notes: x.Notes})
	}
	labels, err := s.ListLabels(ctx)
	if err != nil {
		return nil, err
	}
	for _, x := range labels {
		out.Labels = append(out.Labels, NamedEntry{Name: x.Name, Country: x.Country})
	}
	for _, p := range []People{Authors, Artists} {
		ps, err := s.ListPeople(ctx, p)
		if err != nil {
			return nil, err
		}
		var list []NamedEntry
		for _, x := range ps {
			list = append(list, NamedEntry{Name: x.Name, Country: x.Country})
		}
		if p.Table == Authors.Table {
			out.Authors = list
		} else {
			out.Artists = list
		}
	}
	return out, nil
}

// ImportLists adds the entries that do not exist yet. validField(collection, field) must accept
// only pick-list fields; anything else is reported as a warning and ignored.
func (s *Store) ImportLists(ctx context.Context, in *Lists, validField func(collection, field string) bool) (*ImportResult, error) {
	res := &ImportResult{Warnings: []string{}}
	for c, fields := range in.Options {
		for f, values := range fields {
			if !validField(c, f) {
				res.Warnings = append(res.Warnings, "lista desconhecida ignorada: "+c+"."+f)
				continue
			}
			n, err := s.AddOptions(ctx, c, f, values)
			if err != nil {
				return nil, err
			}
			res.Options.Added += n
			res.Options.Skipped += nonEmpty(values) - n
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	for _, x := range in.Stores {
		if x.Name = strings.TrimSpace(x.Name); x.Name == "" {
			continue
		}
		if x.Kind != "amigo" {
			x.Kind = "loja"
		}
		if x.Kind == "amigo" {
			x.Owner = ""
		}
		r, err := s.db.ExecContext(ctx, `INSERT INTO stores (id,name,phone,address,city,state,instagram,kind,owner,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
			ulid.Make().String(), x.Name, x.Phone, x.Address, x.City, x.State, x.Instagram, x.Kind, x.Owner, x.Notes, now)
		if err != nil {
			return nil, err
		}
		count(&res.Stores, r)
	}
	for _, x := range in.Labels {
		if x.Name = strings.TrimSpace(x.Name); x.Name == "" {
			continue
		}
		r, err := s.db.ExecContext(ctx, "INSERT INTO labels (id,name,country,created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", ulid.Make().String(), x.Name, x.Country, now)
		if err != nil {
			return nil, err
		}
		count(&res.Labels, r)
	}
	for _, sec := range []struct {
		p    People
		list []NamedEntry
		res  *ImportCounts
	}{{Authors, in.Authors, &res.Authors}, {Artists, in.Artists, &res.Artists}} {
		for _, x := range sec.list {
			if x.Name = strings.TrimSpace(x.Name); x.Name == "" {
				continue
			}
			r, err := s.db.ExecContext(ctx, "INSERT INTO "+sec.p.Table+" (id,name,country,created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", //nolint:gosec // G202: fixed table name
				ulid.Make().String(), x.Name, x.Country, now)
			if err != nil {
				return nil, err
			}
			count(sec.res, r)
		}
	}
	return res, nil
}

type rowsAffected interface{ RowsAffected() (int64, error) }

func count(c *ImportCounts, r rowsAffected) {
	if n, _ := r.RowsAffected(); n > 0 {
		c.Added++
	} else {
		c.Skipped++
	}
}

func nonEmpty(values []string) int {
	n := 0
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			n++
		}
	}
	return n
}
