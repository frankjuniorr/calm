package bookinfo

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"calm/api/internal/ratelimit"
)

// OpenLibrary queries openlibrary.org (Internet Archive). No API key needed.
type OpenLibrary struct {
	HTTP        *http.Client
	Base        string             // default https://openlibrary.org
	CoversBase  string             // default https://covers.openlibrary.org
	CoversLimit *ratelimit.Limiter // nil = the shared covers budget
}

func (p *OpenLibrary) Name() string { return "Open Library" }

// Cover checks the covers service directly: it may have a cover for an ISBN
// that has no metadata record. default=false makes it answer 404 instead of a blank image.
func (p *OpenLibrary) Cover(ctx context.Context, isbn string) (string, error) {
	base := p.CoversBase
	if base == "" {
		base = "https://covers.openlibrary.org"
	}
	u := base + "/b/isbn/" + isbn + "-L.jpg?default=false"
	lim := p.CoversLimit
	if lim == nil {
		lim = ratelimit.OpenLibraryCovers // 100 ISBN lookups / 5 min per IP
	}
	if err := lim.Wait(ctx); err != nil {
		return "", err
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodHead, u, nil)
	req.Header.Set("User-Agent", "CALM/1.0")
	resp, err := p.HTTP.Do(req)
	if err != nil {
		return "", fmt.Errorf("Open Library covers: %w", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", ErrNotFound
	}
	return u, nil
}

type olName struct {
	Name string `json:"name"`
}

func (p *OpenLibrary) Lookup(ctx context.Context, isbn string) (*Book, error) {
	base := p.Base
	if base == "" {
		base = "https://openlibrary.org"
	}
	key := "ISBN:" + isbn
	var r map[string]struct {
		Title         string   `json:"title"`
		Subtitle      string   `json:"subtitle"`
		Authors       []olName `json:"authors"`
		Publishers    []olName `json:"publishers"`
		PublishDate   string   `json:"publish_date"`
		NumberOfPages int      `json:"number_of_pages"`
		Excerpts      []struct {
			Text string `json:"text"`
		} `json:"excerpts"`
		Cover struct {
			Large  string `json:"large"`
			Medium string `json:"medium"`
		} `json:"cover"`
	}
	if err := getJSON(ctx, p.HTTP, nil, base+"/api/books?format=json&jscmd=data&bibkeys="+key, &r); err != nil {
		if err == ErrNotFound {
			return nil, err
		}
		return nil, fmt.Errorf("Open Library: %w", err)
	}
	d, ok := r[key]
	if !ok || d.Title == "" {
		return nil, ErrNotFound // the API answers {} for unknown ISBNs
	}
	b := &Book{
		Title:    strings.TrimSpace(d.Title),
		Subtitle: strings.TrimSpace(d.Subtitle),
		Year:     yearOf(d.PublishDate),
		Pages:    d.NumberOfPages,
		CoverURL: d.Cover.Large,
	}
	if b.CoverURL == "" {
		b.CoverURL = d.Cover.Medium
	}
	for _, a := range d.Authors {
		b.Authors = append(b.Authors, a.Name)
	}
	if len(d.Publishers) > 0 {
		b.Publisher = d.Publishers[0].Name
	}
	if len(d.Excerpts) > 0 {
		b.Synopsis = d.Excerpts[0].Text
	}
	return b, nil
}
