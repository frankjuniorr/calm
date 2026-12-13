package store_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"calm/api/internal/collections"
	"calm/api/internal/store"
)

// These tests cover what differs between SQLite and PostgreSQL: JSON attributes, accent and case
// insensitive matching, sorting, unique names and aggregates. CI runs them against both.

func titles(items []*store.Item) (out []string) {
	for _, it := range items {
		out = append(out, it.Data["title"].(string))
	}
	return out
}

func TestListSearchFilterSort(t *testing.T) {
	ctx := context.Background()
	st := openTest(t)
	vinyl := collections.Get("vinyl")
	rows := []map[string]any{
		{"title": "beta", "artists": []string{"Zé Ninguém"}, "release_year": float64(999), "price": float64(0), "first_pressing": true, "store": "Shop"},
		{"title": "Alfa", "artists": []string{"Fulano", "Sicrano"}, "release_year": float64(1979), "price": float64(50), "first_pressing": false, "purchase_date": "2024-03-01", "label": "Selo Um", "label_country": "Brasil"},
		{"title": "Coração", "genres": []string{"Forró"}, "release_year": float64(2001)},
	}
	if err := st.CreateMany(ctx, vinyl, rows); err != nil {
		t.Fatal(err)
	}
	for name, tc := range map[string]struct {
		p    store.ListParams
		want []string
	}{
		"default order ignores case":  {store.ListParams{}, []string{"Alfa", "beta", "Coração"}},
		"number sort":                 {store.ListParams{Sort: "release_year"}, []string{"beta", "Alfa", "Coração"}},
		"nulls last":                  {store.ListParams{Sort: "-price"}, []string{"Alfa", "beta", "Coração"}},
		"search title without accent": {store.ListParams{Q: "coracao"}, []string{"Coração"}},
		"search inside attributes":    {store.ListParams{Q: "ze nin"}, []string{"beta"}},
		"multi filter":                {store.ListParams{Filters: map[string]string{"artists": "Sicrano"}}, []string{"Alfa"}},
		"bool filter":                 {store.ListParams{Filters: map[string]string{"first_pressing": "true"}}, []string{"beta"}},
		"core filter":                 {store.ListParams{Filters: map[string]string{"store": "Shop"}}, []string{"beta"}},
		"pending":                     {store.ListParams{Pending: "1"}, []string{"beta", "Coração"}},
		"gift":                        {store.ListParams{Gift: "1"}, []string{"beta"}},
		"not checked on spotify":      {store.ListParams{Spotify: "1"}, nil},
	} {
		tc.p.Collection = vinyl
		got, total, err := st.List(ctx, tc.p)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !slices.Equal(titles(got), tc.want) || total != len(tc.want) {
			t.Errorf("%s: got %v (total %d), want %v", name, titles(got), total, tc.want)
		}
	}

	stats, err := st.Stats(ctx, vinyl)
	if err != nil {
		t.Fatal(err)
	}
	if stats.Total != 3 || stats.Gifts != 1 || stats.Spent != 50 || len(stats.SpendByYear) != 1 || stats.SpendByYear[0].Label != "2024" {
		t.Errorf("stats: %+v", stats)
	}
	labels := map[string][]string{}
	for _, b := range stats.Breakdowns {
		for _, p := range b.Data {
			labels[b.Key] = append(labels[b.Key], p.Label)
		}
	}
	if got := labels["first_pressing:bool"]; !slices.Equal(got, []string{"Sim", "Não"}) {
		t.Errorf("bool breakdown: %v", got)
	}
	if got := labels["release_year:decade"]; !slices.Equal(got, []string{"990s", "1970s", "2000s"}) {
		t.Errorf("decade breakdown: %v", got)
	}
	if got := st.UsageCounts(ctx, "vinyl", "artists"); got["Fulano"] != 1 || got["Zé Ninguém"] != 1 {
		t.Errorf("usage counts: %v", got)
	}
}

func TestRegistries(t *testing.T) {
	ctx := context.Background()
	st := openTest(t)
	vinyl := collections.Get("vinyl")
	if _, err := st.Create(ctx, vinyl, map[string]any{"title": "T", "store": "Loja Um", "label": "Selo Um", "label_country": "Brasil", "artists": []string{"Banda"}}); err != nil {
		t.Fatal(err)
	}
	if err := st.SeedRegistries(ctx); err != nil {
		t.Fatal(err)
	}
	if err := st.SeedPeople(ctx, store.Artists); err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateLabel(ctx, store.Label{Name: "selo um"}); !errors.Is(err, store.ErrDuplicate) {
		t.Errorf("duplicate label ignoring case: %v", err)
	}
	if _, err := st.CreateStore(ctx, store.Shop{Name: "LOJA UM"}); !errors.Is(err, store.ErrDuplicate) {
		t.Errorf("duplicate store: %v", err)
	}
	labels, err := st.ListLabels(ctx)
	if err != nil || len(labels) != 1 || labels[0].Country != "Brasil" || labels[0].Items != 1 {
		t.Fatalf("labels: %+v err=%v", labels, err)
	}
	if err := st.DeleteLabel(ctx, labels[0].ID); !errors.Is(err, store.ErrInUse) {
		t.Errorf("delete label in use: %v", err)
	}
	shops, err := st.ListStores(ctx)
	if err != nil || len(shops) != 1 || shops[0].Items != 1 {
		t.Fatalf("stores: %+v err=%v", shops, err)
	}
	people, err := st.ListPeople(ctx, store.Artists)
	if err != nil || len(people) != 1 || people[0].Items != 1 {
		t.Fatalf("artists: %+v err=%v", people, err)
	}

	box, err := st.CreateBox(ctx, store.Box{Name: "Caixa", Authors: []string{"A"}, Year: 2000})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.CreateBox(ctx, store.Box{Name: "caixa"}); !errors.Is(err, store.ErrDuplicate) {
		t.Errorf("duplicate box: %v", err)
	}
	if got, err := st.BoxByName(ctx, "CAIXA"); err != nil || got.ID != box.ID {
		t.Errorf("box by name: %v %v", got, err)
	}

	items, err := st.All(ctx, vinyl)
	if err != nil {
		t.Fatal(err)
	}
	link := store.SpotifyLink{ItemID: items[0].ID, AlbumID: "abc", Manual: true, CheckedAt: time.Now()}
	if err := st.SaveSpotifyLink(ctx, link); err != nil {
		t.Fatal(err)
	}
	if got, err := st.SpotifyLink(ctx, items[0].ID); err != nil || got == nil || !got.Manual || got.AlbumID != "abc" {
		t.Errorf("spotify link: %+v %v", got, err)
	}
	if err := st.SetSetting(ctx, "k", "1"); err != nil {
		t.Fatal(err)
	}
	if err := st.SetSetting(ctx, "k", "2"); err != nil || st.Setting(ctx, "k") != "2" {
		t.Errorf("setting upsert: %v %q", err, st.Setting(ctx, "k"))
	}
}
