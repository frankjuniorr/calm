package store_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"calm/api/internal/collections"
	"calm/api/internal/store"
)

func TestCopyToPostgres(t *testing.T) {
	if os.Getenv("CALM_TEST_DATABASE_URL") == "" {
		t.Skip("CALM_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	src, err := store.Open(filepath.Join(t.TempDir(), "calm.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = src.Close() })
	it, err := src.Create(ctx, collections.Get("vinyl"), map[string]any{"title": "T", "artists": []string{"A"}, "price": float64(10)})
	if err != nil {
		t.Fatal(err)
	}
	if err := src.SaveSpotifyLink(ctx, store.SpotifyLink{ItemID: it.ID, AlbumID: "x", Manual: true, CheckedAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	if _, err := src.CreateBox(ctx, store.Box{Name: "B", Year: 1999}); err != nil {
		t.Fatal(err)
	}

	dst := openTest(t)
	counts, err := src.CopyTo(ctx, dst)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]int{}
	for _, c := range counts {
		got[c.Table] = c.Rows
	}
	if got["items"] != 1 || got["spotify_links"] != 1 || got["boxes"] != 1 {
		t.Fatalf("counts: %v", got)
	}
	copied, err := dst.Get(ctx, "vinyl", it.ID)
	if err != nil || copied.Data["title"] != "T" || copied.Data["price"] != float64(10) {
		t.Fatalf("item: %+v %v", copied, err)
	}
	if l, err := dst.SpotifyLink(ctx, it.ID); err != nil || l == nil || !l.Manual {
		t.Fatalf("link: %+v %v", l, err)
	}
	if _, err := src.CopyTo(ctx, dst); err == nil {
		t.Fatal("copying into a database with data must fail")
	}
}
