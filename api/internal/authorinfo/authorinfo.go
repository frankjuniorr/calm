// Package authorinfo finds a person's country and profile picture on the internet.
//
// Each source is a Finder (strategy pattern); today the only one is Wikidata,
// which links people to their citizenship, birthplace and a Wikimedia Commons photo.
package authorinfo

import (
	"context"
	"errors"
	"strings"

	"golang.org/x/text/unicode/norm"
)

// Result is what a source knows about a person. Countries holds candidate
// country names in Portuguese, most relevant first (citizenship, then birthplace).
type Result struct {
	Name        string   `json:"name"`
	Description string   `json:"description,omitempty"`
	Countries   []string `json:"countries,omitempty"`
	ImageURL    string   `json:"image_url,omitempty"`
	ImageSource string   `json:"image_source,omitempty"` // set when the photo came from another source
	SourceURL   string   `json:"source_url,omitempty"`
	Source      string   `json:"source"`
}

// Finder is one source of author data.
type Finder interface {
	Name() string
	Find(ctx context.Context, name string) (*Result, error)
}

var ErrNotFound = errors.New("não encontrado na internet")

// Chain asks the finders in order: the first one that knows the person wins, and
// when it has no photo the next finders are asked for one (e.g. Wikidata, then Discogs).
type Chain []Finder

func (c Chain) Name() string { return "internet" }

func (c Chain) Find(ctx context.Context, name string) (*Result, error) {
	var res *Result
	lastErr := ErrNotFound
	for _, f := range c {
		if res != nil && res.ImageURL != "" {
			break
		}
		r, err := f.Find(ctx, name)
		if err != nil {
			if !errors.Is(err, ErrNotFound) {
				lastErr = err
			}
			continue
		}
		if res == nil {
			res = r
		} else if r.ImageURL != "" {
			res.ImageURL, res.ImageSource = r.ImageURL, r.Source
		}
	}
	if res == nil {
		return nil, lastErr
	}
	return res, nil
}

// aliases maps names used by the sources to the spelling used in CALM.
var aliases = map[string]string{
	"estados unidos":            "EUA",
	"estados unidos da america": "EUA",
	"reino unido":               "Inglaterra",
	"reino unido da gra-bretanha e irlanda do norte": "Inglaterra",
	"imperio do brasil":  "Brasil",
	"reino de portugal":  "Portugal",
	"uniao sovietica":    "Rússia",
	"imperio russo":      "Rússia",
	"alemanha nazi":      "Alemanha",
	"alemanha ocidental": "Alemanha",
	"imperio alemao":     "Alemanha",
}

// fold lowercases and strips accents: "Suíça" == "suica".
func fold(s string) string {
	var b strings.Builder
	for _, r := range norm.NFD.String(strings.ToLower(strings.TrimSpace(s))) {
		if r < 0x300 || r > 0x36f {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// MatchCountry picks the first candidate that exists in options (accent and
// case insensitive, aliases applied) and returns it with the options' spelling.
// With no match it returns the first candidate (after aliases), so a new
// country can still be registered.
func MatchCountry(candidates, options []string) string {
	known := map[string]string{}
	for _, o := range options {
		known[fold(o)] = o
	}
	var first string
	for _, c := range candidates {
		if a, ok := aliases[fold(c)]; ok {
			c = a
		}
		if first == "" {
			first = c
		}
		if o, ok := known[fold(c)]; ok {
			return o
		}
	}
	return first
}
