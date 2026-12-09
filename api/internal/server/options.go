package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"calm/api/internal/collections"
	"calm/api/internal/store"
)

// Pick lists (select / multiselect fields) live only in the options table. These helpers keep the
// table in sync with the items and validate strict fields against it.

// seedOptions registers every value already used by items (idempotent; runs at startup, so an
// existing database migrated from a version with hardcoded lists keeps all values in use).
func (s *Server) seedOptions(ctx context.Context) {
	added := 0
	for _, c := range collections.All() {
		for _, fl := range c.OptionFields() {
			n, err := s.st.SeedOptions(ctx, c.Key, fl.Key, collections.IsCore(fl.Key))
			if err != nil {
				slog.Error("seed options", "collection", c.Key, "field", fl.Key, "err", err)
				continue
			}
			added += n
		}
	}
	if added > 0 {
		slog.Info("pick lists backfilled from items", "added", added)
	}
}

// fieldValues returns the values of a field in coerced ([]string) or stored ([]any / string) form.
func fieldValues(v any) []string {
	switch x := v.(type) {
	case string:
		if x = strings.TrimSpace(x); x != "" {
			return []string{x}
		}
	case []string:
		return x
	case []any:
		out := make([]string, 0, len(x))
		for _, e := range x {
			if str, ok := e.(string); ok && strings.TrimSpace(str) != "" {
				out = append(out, str)
			}
		}
		return out
	}
	return nil
}

// registerOptions adds the pick-list values of an item to the options table.
func (s *Server) registerOptions(ctx context.Context, c *collections.Collection, data map[string]any) {
	for _, fl := range c.OptionFields() {
		if vals := fieldValues(data[fl.Key]); len(vals) > 0 {
			if _, err := s.st.AddOptions(ctx, c.Key, fl.Key, vals); err != nil {
				slog.Warn("register options", "collection", c.Key, "field", fl.Key, "err", err)
			}
		}
	}
}

// checkStrict validates strict pick-list fields against the database and rewrites values to the
// registered spelling (accent/case-insensitive match).
func (s *Server) checkStrict(ctx context.Context, c *collections.Collection, data map[string]any) error {
	for _, fl := range c.OptionFields() {
		if !fl.Strict {
			continue
		}
		vals := fieldValues(data[fl.Key])
		if len(vals) == 0 {
			continue
		}
		known := map[string]string{}
		for _, o := range s.st.Options(ctx, c.Key, fl.Key) {
			known[collections.Normalize(o)] = o
		}
		out := make([]string, 0, len(vals))
		for _, v := range vals {
			reg, ok := known[collections.Normalize(v)]
			if !ok {
				return fmt.Errorf("%s: %q não está cadastrado (cadastre em Listas ou importe com `calm options import`)", fl.Label, v)
			}
			out = append(out, reg)
		}
		if fl.Type == collections.Multi {
			data[fl.Key] = out
		} else {
			data[fl.Key] = out[0]
		}
	}
	return nil
}

// usageCounts counts items per value; core columns (e.g. electronic store) are counted directly.
func (s *Server) usageCounts(ctx context.Context, c *collections.Collection, fl *collections.Field) map[string]int {
	if !collections.IsCore(fl.Key) {
		return s.st.UsageCounts(ctx, c.Key, fl.Key)
	}
	out := map[string]int{}
	items, err := s.st.All(ctx, c)
	if err != nil {
		return out
	}
	for _, it := range items {
		for _, v := range fieldValues(it.Data[fl.Key]) {
			out[v]++
		}
	}
	return out
}

// renameOption renames (or merges) a list entry and rewrites the items that use it.
func (s *Server) renameOption(w http.ResponseWriter, r *http.Request) {
	c, fl := s.optionField(w, r)
	if c == nil {
		return
	}
	var body struct {
		From string `json:"from"`
		To   string `json:"to"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	from, to := strings.TrimSpace(body.From), strings.TrimSpace(body.To)
	if from == "" || to == "" {
		fail(w, 422, errors.New("informe o valor atual e o novo"))
		return
	}
	ctx := r.Context()
	// keep the registered spelling when renaming onto an existing entry (merge)
	for _, o := range s.st.Options(ctx, c.Key, fl.Key) {
		if collections.Normalize(o) == collections.Normalize(to) && !strings.EqualFold(o, from) {
			to = o
		}
	}
	if err := s.st.RenameOption(ctx, c.Key, fl.Key, from, to); err != nil {
		registryErr(w, err)
		return
	}
	items, err := s.st.All(ctx, c)
	if err != nil {
		fail(w, 500, err)
		return
	}
	changed := 0
	for _, it := range items {
		vals := fieldValues(it.Data[fl.Key])
		hit := false
		seen := map[string]bool{}
		out := make([]string, 0, len(vals))
		for _, v := range vals {
			if strings.EqualFold(v, from) {
				v, hit = to, true
			}
			if k := collections.Normalize(v); !seen[k] {
				seen[k] = true
				out = append(out, v)
			}
		}
		if !hit {
			continue
		}
		if fl.Type == collections.Multi {
			it.Data[fl.Key] = out
		} else {
			it.Data[fl.Key] = out[0]
		}
		if _, err := s.st.Update(ctx, c, it.ID, it.Data); err != nil {
			fail(w, 500, err)
			return
		}
		changed++
	}
	writeJSON(w, 200, map[string]any{"value": to, "items": changed})
}

// exportLists dumps every pick list and registry (format accepted by importLists / `calm options import`).
func (s *Server) exportLists(w http.ResponseWriter, r *http.Request) {
	out, err := s.st.ExportLists(r.Context())
	if err != nil {
		fail(w, 500, err)
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="calm-lists.json"`)
	writeJSON(w, 200, out)
}

// importLists adds the entries of a lists file that do not exist yet (idempotent).
func (s *Server) importLists(w http.ResponseWriter, r *http.Request) {
	var in store.Lists
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<20)).Decode(&in); err != nil {
		fail(w, 400, fmt.Errorf("json inválido: %w", err))
		return
	}
	if in.Version != 0 && in.Version != 1 {
		fail(w, 422, fmt.Errorf("versão do arquivo não suportada: %d", in.Version))
		return
	}
	res, err := s.st.ImportLists(r.Context(), &in, func(col, field string) bool {
		c := collections.Get(col)
		if c == nil {
			return false
		}
		fl := c.Field(field)
		return fl != nil && fl.HasOptionList()
	})
	if err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 200, res)
}
