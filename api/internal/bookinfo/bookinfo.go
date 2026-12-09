// Package bookinfo looks up book metadata by ISBN from external services.
//
// Each service is a Provider (strategy pattern). A Resolver picks the provider
// for a book: Brazilian books go to BrasilAPI (the CBL registry), the rest to
// Open Library. New services only need to implement Provider and be wired in
// the Resolver.
package bookinfo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"calm/api/internal/ratelimit"
)

// Book is the provider-neutral result. Empty fields mean "unknown".
type Book struct {
	ISBN      string   `json:"isbn"`
	Title     string   `json:"title,omitempty"`
	Subtitle  string   `json:"subtitle,omitempty"`
	Authors   []string `json:"authors,omitempty"`
	Publisher string   `json:"publisher,omitempty"`
	Year      int      `json:"year,omitempty"`
	Pages     int      `json:"pages,omitempty"`
	Synopsis  string   `json:"synopsis,omitempty"`
	CoverURL  string   `json:"cover_url,omitempty"`
	// CoverSource names the service the cover came from when it is not the main provider.
	CoverSource string `json:"cover_source,omitempty"`
}

// Provider is one metadata source.
type Provider interface {
	Name() string
	Lookup(ctx context.Context, isbn string) (*Book, error)
}

// CoverFinder is a source that can find just a cover image for an ISBN.
type CoverFinder interface {
	Name() string
	Cover(ctx context.Context, isbn string) (string, error)
}

var (
	ErrNotFound    = errors.New("livro não encontrado")
	ErrInvalidISBN = errors.New("ISBN inválido: use 10 ou 13 dígitos")
)

// Resolver chooses the provider for a book based on its country.
type Resolver struct {
	Brazil  Provider
	Foreign Provider
	// Covers are tried in order when the chosen provider returns no cover.
	Covers []CoverFinder
}

func NewResolver() *Resolver {
	hc := &http.Client{Timeout: 15 * time.Second}
	ol := &OpenLibrary{HTTP: hc}
	return &Resolver{Brazil: &BrasilAPI{HTTP: hc}, Foreign: ol, Covers: []CoverFinder{ol}}
}

// For returns the provider for a country. With no country, a Brazilian ISBN
// prefix (978-65 / 978-85) decides.
func (r *Resolver) For(country, isbn string) Provider {
	c := strings.ToLower(strings.TrimSpace(country))
	if c == "brasil" || c == "brazil" || (c == "" && brazilianISBN(isbn)) {
		return r.Brazil
	}
	return r.Foreign
}

// Lookup normalizes the ISBN and asks the provider chosen for the country.
func (r *Resolver) Lookup(ctx context.Context, isbn, country string) (*Book, string, error) {
	n, err := Normalize(isbn)
	if err != nil {
		return nil, "", err
	}
	p := r.For(country, n)
	b, err := p.Lookup(ctx, n)
	if err != nil {
		return nil, p.Name(), err
	}
	b.ISBN = n
	if b.CoverURL == "" {
		r.fillCover(ctx, p, b)
	}
	return b, p.Name(), nil
}

// fillCover asks the fallback sources for a cover, skipping the provider that already answered.
func (r *Resolver) fillCover(ctx context.Context, done Provider, b *Book) {
	for _, c := range r.Covers {
		if c.Name() == done.Name() {
			continue
		}
		if u, err := c.Cover(ctx, b.ISBN); err == nil && u != "" {
			b.CoverURL, b.CoverSource = u, c.Name()
			return
		}
	}
}

// Normalize strips separators and validates the length.
func Normalize(isbn string) (string, error) {
	var b strings.Builder
	for _, r := range strings.ToUpper(isbn) {
		if r >= '0' && r <= '9' || r == 'X' {
			b.WriteRune(r)
		}
	}
	s := b.String()
	if len(s) != 10 && len(s) != 13 {
		return "", ErrInvalidISBN
	}
	return s, nil
}

func brazilianISBN(isbn string) bool {
	return strings.HasPrefix(isbn, "97865") || strings.HasPrefix(isbn, "97885") ||
		len(isbn) == 10 && (strings.HasPrefix(isbn, "65") || strings.HasPrefix(isbn, "85"))
}

var yearRe = regexp.MustCompile(`\b(1[5-9]\d\d|20\d\d)\b`)

// yearOf extracts a 4-digit year from free text like "March 2004" or "2004-03".
func yearOf(s string) int {
	y, _ := strconv.Atoi(yearRe.FindString(s))
	return y
}

// getJSON fetches url; with a limiter, the request waits for its slot and a 429 is retried once.
func getJSON(ctx context.Context, hc *http.Client, lim *ratelimit.Limiter, url string, out any) error {
	var resp *http.Response
	for attempt := 0; ; attempt++ {
		if lim != nil {
			if err := lim.Wait(ctx); err != nil {
				return err
			}
		}
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		req.Header.Set("User-Agent", "CALM/1.0")
		req.Header.Set("Accept", "application/json")
		var err error
		if resp, err = hc.Do(req); err != nil {
			return err
		}
		if resp.StatusCode != http.StatusTooManyRequests || lim == nil || attempt >= 1 {
			break
		}
		resp.Body.Close()
		if err := ratelimit.Sleep(ctx, ratelimit.RetryAfter(resp.Header.Get("Retry-After"), 10*time.Second)); err != nil {
			return err
		}
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusTooManyRequests {
		return errors.New("limite de requisições do serviço atingido, tente de novo em instantes")
	}
	if resp.StatusCode == http.StatusNotFound {
		return ErrNotFound
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(out)
}
