package bookinfo

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"calm/api/internal/ratelimit"
)

// BrasilAPI queries brasilapi.com.br, which aggregates the CBL (the Brazilian
// ISBN agency) and other Brazilian sources. No API key needed.
type BrasilAPI struct {
	HTTP  *http.Client
	Base  string             // default https://brasilapi.com.br
	Limit *ratelimit.Limiter // nil = the shared BrasilAPI budget
}

func (p *BrasilAPI) Name() string { return "BrasilAPI" }

func (p *BrasilAPI) Lookup(ctx context.Context, isbn string) (*Book, error) {
	base := p.Base
	if base == "" {
		base = "https://brasilapi.com.br"
	}
	var r struct {
		Title     string   `json:"title"`
		Subtitle  string   `json:"subtitle"`
		Authors   []string `json:"authors"`
		Publisher string   `json:"publisher"`
		Synopsis  string   `json:"synopsis"`
		Year      int      `json:"year"`
		PageCount int      `json:"page_count"`
		CoverURL  string   `json:"cover_url"`
	}
	lim := p.Limit
	if lim == nil {
		lim = ratelimit.BrasilAPI
	}
	if err := getJSON(ctx, p.HTTP, lim, base+"/api/isbn/v1/"+isbn, &r); err != nil {
		if err == ErrNotFound {
			return nil, err
		}
		return nil, fmt.Errorf("BrasilAPI: %w", err)
	}
	if r.Title == "" {
		return nil, ErrNotFound
	}
	return &Book{
		Title:     strings.TrimSpace(r.Title),
		Subtitle:  strings.TrimSpace(r.Subtitle),
		Authors:   r.Authors,
		Publisher: strings.TrimSpace(r.Publisher),
		Year:      r.Year,
		Pages:     r.PageCount,
		Synopsis:  strings.TrimSpace(r.Synopsis),
		CoverURL:  r.CoverURL,
	}, nil
}
