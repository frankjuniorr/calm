package store_test

import (
	"context"
	"testing"

	"calm/api/internal/collections"
	"calm/api/internal/store"
	"calm/api/internal/store/storetest"
)

func openTest(t *testing.T) *store.Store {
	t.Helper()
	st, err := storetest.Open(t, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func TestImportListsIdempotent(t *testing.T) {
	ctx := context.Background()
	st := openTest(t)
	in := &store.Lists{
		Version: 1,
		Options: map[string]map[string][]string{
			"vinyl": {"genres": {"Rock", "Jazz", "rock", " "}},
			"book":  {"nope": {"x"}},
		},
		Stores:  []store.StoreEntry{{Name: "Shop A"}, {Name: "Friend B", Kind: "amigo", Owner: "ignored"}},
		Labels:  []store.NamedEntry{{Name: "Label X", Country: "Country Y"}},
		Authors: []store.NamedEntry{{Name: "Author One"}},
		Artists: []store.NamedEntry{{Name: "Artist One"}},
	}
	valid := func(c, f string) bool {
		col := collections.Get(c)
		return col != nil && col.Field(f) != nil && col.Field(f).HasOptionList()
	}
	res, err := st.ImportLists(ctx, in, valid)
	if err != nil {
		t.Fatal(err)
	}
	if res.Options.Added != 2 || res.Options.Skipped != 1 || res.Stores.Added != 2 || res.Labels.Added != 1 ||
		res.Authors.Added != 1 || res.Artists.Added != 1 || len(res.Warnings) != 1 {
		t.Fatalf("first import: %+v", res)
	}
	res, err = st.ImportLists(ctx, in, valid)
	if err != nil {
		t.Fatal(err)
	}
	if res.Options.Added != 0 || res.Stores.Added != 0 || res.Stores.Skipped != 2 || res.Labels.Added != 0 || res.Artists.Skipped != 1 {
		t.Fatalf("second import must add nothing: %+v", res)
	}

	out, err := st.ExportLists(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if g := out.Options["vinyl"]["genres"]; len(g) != 2 || g[0] != "Jazz" || g[1] != "Rock" {
		t.Fatalf("export genres: %v", g)
	}
	if len(out.Stores) != 2 || len(out.Labels) != 1 || out.Labels[0].Country != "Country Y" || len(out.Authors) != 1 || len(out.Artists) != 1 {
		t.Fatalf("export: %+v", out)
	}
	for _, s := range out.Stores {
		if s.Name == "Friend B" && (s.Kind != "amigo" || s.Owner != "") {
			t.Fatalf("friend store: %+v", s)
		}
	}
}

func TestSeedAndRenameOptions(t *testing.T) {
	ctx := context.Background()
	st := openTest(t)
	c := collections.Get("book")
	if _, err := st.Create(ctx, c, map[string]any{"title": "T", "tags": []string{"Alpha", "Beta"}, "country": "Somewhere"}); err != nil {
		t.Fatal(err)
	}
	if n, err := st.SeedOptions(ctx, "book", "tags", false); err != nil || n != 2 {
		t.Fatalf("seed tags: n=%d err=%v", n, err)
	}
	if n, _ := st.SeedOptions(ctx, "book", "tags", false); n != 0 {
		t.Fatalf("seed must be idempotent, added %d", n)
	}
	if n, _ := st.SeedOptions(ctx, "book", "country", false); n != 1 {
		t.Fatalf("seed country: %d", n)
	}
	if err := st.RenameOption(ctx, "book", "tags", "Alpha", "Gamma"); err != nil {
		t.Fatal(err)
	}
	if got := st.Options(ctx, "book", "tags"); len(got) != 2 || got[0] != "Beta" || got[1] != "Gamma" {
		t.Fatalf("after rename: %v", got)
	}
	if err := st.RenameOption(ctx, "book", "tags", "missing", "x"); err != store.ErrNotFound {
		t.Fatalf("rename missing: %v", err)
	}
}
