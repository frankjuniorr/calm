package bookinfo

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNormalize(t *testing.T) {
	for in, want := range map[string]string{
		"978-65-02-12479-6": "9786502124796",
		" 85 359 1484 x ":   "853591484X",
	} {
		if got, err := Normalize(in); err != nil || got != want {
			t.Errorf("Normalize(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	if _, err := Normalize("123"); !errors.Is(err, ErrInvalidISBN) {
		t.Errorf("short ISBN: got %v", err)
	}
}

func TestResolverFor(t *testing.T) {
	r := NewResolver()
	cases := []struct {
		country, isbn, want string
	}{
		{"Brasil", "9780140449136", "BrasilAPI"},
		{"brazil", "9780140449136", "BrasilAPI"},
		{"Estados Unidos", "9786502124796", "Open Library"},
		{"", "9786502124796", "BrasilAPI"},    // no country: Brazilian prefix
		{"", "9780140449136", "Open Library"}, // no country: foreign prefix
	}
	for _, c := range cases {
		if got := r.For(c.country, c.isbn).Name(); got != c.want {
			t.Errorf("For(%q, %q) = %s; want %s", c.country, c.isbn, got, c.want)
		}
	}
}

func serve(t *testing.T, path, body string) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != path {
			http.NotFound(w, r)
			return
		}
		w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestBrasilAPI(t *testing.T) {
	srv := serve(t, "/api/isbn/v1/9786502124796", `{"title":"Crônicas da Serra","subtitle":"Subsídios","authors":["Joana Prado Melo"],"publisher":"Editora Exemplo","year":2026,"page_count":224,"cover_url":null}`)
	p := &BrasilAPI{HTTP: srv.Client(), Base: srv.URL}
	b, err := p.Lookup(context.Background(), "9786502124796")
	if err != nil {
		t.Fatal(err)
	}
	if b.Title != "Crônicas da Serra" || b.Pages != 224 || b.Year != 2026 || len(b.Authors) != 1 || b.CoverURL != "" {
		t.Errorf("unexpected book: %+v", b)
	}
	if _, err := p.Lookup(context.Background(), "9780000000000"); !errors.Is(err, ErrNotFound) {
		t.Errorf("missing ISBN: got %v", err)
	}
}

func TestOpenLibrary(t *testing.T) {
	srv := serve(t, "/api/books", `{"ISBN:9780140449136":{"title":"The Odyssey","authors":[{"name":"Homer"}],"publishers":[{"name":"Penguin"}],"publish_date":"March 2003","number_of_pages":541,"cover":{"large":"https://covers/L.jpg","medium":"https://covers/M.jpg"}}}`)
	p := &OpenLibrary{HTTP: srv.Client(), Base: srv.URL}
	b, err := p.Lookup(context.Background(), "9780140449136")
	if err != nil {
		t.Fatal(err)
	}
	if b.Title != "The Odyssey" || b.Authors[0] != "Homer" || b.Publisher != "Penguin" || b.Year != 2003 || b.Pages != 541 || b.CoverURL != "https://covers/L.jpg" {
		t.Errorf("unexpected book: %+v", b)
	}
	if _, err := p.Lookup(context.Background(), "9780000000000"); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown ISBN (API answers {}): got %v", err)
	}
}

type fakeProvider struct {
	name string
	book Book
}

func (f *fakeProvider) Name() string { return f.name }
func (f *fakeProvider) Lookup(context.Context, string) (*Book, error) {
	b := f.book
	return &b, nil
}

type fakeCovers struct {
	name, url string
	calls     int
}

func (f *fakeCovers) Name() string { return f.name }
func (f *fakeCovers) Cover(context.Context, string) (string, error) {
	f.calls++
	if f.url == "" {
		return "", ErrNotFound
	}
	return f.url, nil
}

func TestResolverCoverFallback(t *testing.T) {
	ctx := context.Background()
	covers := &fakeCovers{name: "Open Library", url: "https://covers/x.jpg"}
	r := &Resolver{
		Brazil:  &fakeProvider{name: "BrasilAPI", book: Book{Title: "Livro"}},
		Foreign: &fakeProvider{name: "Open Library", book: Book{Title: "Book"}},
		Covers:  []CoverFinder{covers},
	}

	// Brazilian book without cover: falls back to Open Library covers.
	b, _, err := r.Lookup(ctx, "9786502124796", "Brasil")
	if err != nil || b.CoverURL != "https://covers/x.jpg" || b.CoverSource != "Open Library" {
		t.Fatalf("fallback: %+v, %v", b, err)
	}

	// The provider that already answered is not asked again.
	covers.calls = 0
	b, _, _ = r.Lookup(ctx, "9780140449136", "Portugal")
	if covers.calls != 0 || b.CoverURL != "" {
		t.Errorf("same provider asked again: calls=%d cover=%q", covers.calls, b.CoverURL)
	}

	// A cover from the main provider wins: no fallback call.
	r.Brazil = &fakeProvider{name: "BrasilAPI", book: Book{Title: "Livro", CoverURL: "https://main.jpg"}}
	b, _, _ = r.Lookup(ctx, "9786502124796", "Brasil")
	if covers.calls != 0 || b.CoverURL != "https://main.jpg" || b.CoverSource != "" {
		t.Errorf("main cover overridden: %+v calls=%d", b, covers.calls)
	}
}

func TestOpenLibraryCover(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/b/isbn/9788535914849-L.jpg" && r.URL.Query().Get("default") == "false" {
			return // 200
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()
	p := &OpenLibrary{HTTP: srv.Client(), CoversBase: srv.URL}
	if u, err := p.Cover(context.Background(), "9788535914849"); err != nil || u == "" {
		t.Errorf("existing cover: %q, %v", u, err)
	}
	if _, err := p.Cover(context.Background(), "9786502124796"); !errors.Is(err, ErrNotFound) {
		t.Errorf("missing cover: got %v", err)
	}
}
