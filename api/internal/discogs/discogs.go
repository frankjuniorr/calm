// Package discogs is a small client for the Discogs API used to pre-fill vinyl records.
package discogs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"calm/api/internal/collections"
	"calm/api/internal/ratelimit"
)

var ErrNoToken = errors.New("integração com o Discogs não configurada")

type Client struct {
	Token string
	HTTP  *http.Client
	Base  string
	Limit *ratelimit.Limiter // nil = the shared Discogs budget
}

func (c *Client) limiter() *ratelimit.Limiter {
	if c.Limit != nil {
		return c.Limit
	}
	return ratelimit.Discogs
}

func New(token string) *Client {
	return &Client{Token: token, HTTP: &http.Client{Timeout: 15 * time.Second}, Base: "https://api.discogs.com"}
}

var errNotFound = errors.New("not found")

func (c *Client) get(ctx context.Context, path string, q url.Values, out any) error {
	return c.do(ctx, http.MethodGet, path, q, out)
}

func (c *Client) do(ctx context.Context, method, path string, q url.Values, out any) error {
	if c.Token == "" {
		return ErrNoToken
	}
	u := c.Base + path
	if len(q) > 0 {
		u += "?" + q.Encode()
	}
	var (
		resp *http.Response
		body []byte
	)
	// every Discogs call shares one budget (60/min per IP); a 429 is waited out and retried
	for attempt := 0; ; attempt++ {
		if err := c.limiter().Wait(ctx); err != nil {
			return err
		}
		req, _ := http.NewRequestWithContext(ctx, method, u, nil)
		req.Header.Set("Authorization", "Discogs token="+c.Token)
		req.Header.Set("User-Agent", "CALM/1.0 +https://github.com/frankjuniorr/calm")
		var err error
		resp, err = c.HTTP.Do(req)
		if err != nil {
			return fmt.Errorf("discogs: %w", err)
		}
		body, _ = io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		resp.Body.Close()
		if resp.StatusCode != http.StatusTooManyRequests || attempt >= 2 {
			break
		}
		wait := ratelimit.RetryAfter(resp.Header.Get("Retry-After"), 15*time.Second)
		slog.Warn("discogs rate limited, waiting", "path", path, "wait", wait)
		if err := ratelimit.Sleep(ctx, wait); err != nil {
			return err
		}
	}
	if method != http.MethodGet {
		slog.Info("discogs write", "method", method, "path", path, "status", resp.StatusCode, "body", string(body[:min(len(body), 200)]))
	}
	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		return errors.New("discogs: token inválido (401)")
	case resp.StatusCode == http.StatusNotFound:
		return errNotFound
	case resp.StatusCode == http.StatusTooManyRequests:
		return errors.New("discogs: limite de requisições atingido, tente em 1 minuto")
	case resp.StatusCode >= 400:
		return fmt.Errorf("discogs: HTTP %d", resp.StatusCode)
	}
	if out == nil || len(body) == 0 {
		return nil
	}
	return json.Unmarshal(body, out)
}

// Identity validates the token and returns the Discogs username.
func (c *Client) Identity(ctx context.Context) (string, error) {
	var r struct {
		Username string `json:"username"`
	}
	if err := c.get(ctx, "/oauth/identity", nil, &r); err != nil {
		return "", err
	}
	return r.Username, nil
}

type Result struct {
	ID      int    `json:"id"`
	Artist  string `json:"artist"`
	Title   string `json:"title"`
	Year    string `json:"year,omitempty"`
	Country string `json:"country,omitempty"`
	Format  string `json:"format,omitempty"`
	Label   string `json:"label,omitempty"`
	Thumb   string `json:"thumb,omitempty"`
}

var disambig = regexp.MustCompile(`\s*\(\d+\)$`)

func cleanName(s string) string { return strings.TrimSpace(disambig.ReplaceAllString(s, "")) }

func (c *Client) Search(ctx context.Context, artist, title string) ([]Result, error) {
	run := func(format string) ([]Result, error) {
		q := url.Values{"type": {"release"}, "per_page": {"15"}}
		if artist != "" {
			q.Set("artist", artist)
		}
		if title != "" {
			q.Set("release_title", title)
		}
		if format != "" {
			q.Set("format", format)
		}
		var r struct {
			Results []struct {
				ID      int      `json:"id"`
				Title   string   `json:"title"`
				Year    string   `json:"year"`
				Country string   `json:"country"`
				Format  []string `json:"format"`
				Label   []string `json:"label"`
				Thumb   string   `json:"thumb"`
				Cover   string   `json:"cover_image"`
			} `json:"results"`
		}
		if err := c.get(ctx, "/database/search", q, &r); err != nil {
			return nil, err
		}
		var out []Result
		for _, x := range r.Results {
			res := Result{ID: x.ID, Year: x.Year, Country: x.Country, Format: strings.Join(x.Format, ", "), Thumb: x.Thumb}
			if res.Thumb == "" || strings.Contains(res.Thumb, "spacer.gif") {
				res.Thumb = x.Cover
			}
			if len(x.Label) > 0 {
				res.Label = cleanName(x.Label[0])
			}
			// Discogs titles come as "Artist - Album"
			if a, t, ok := strings.Cut(x.Title, " - "); ok {
				res.Artist, res.Title = cleanName(a), t
			} else {
				res.Title = x.Title
			}
			out = append(out, res)
		}
		return out, nil
	}
	res, err := run("Vinyl")
	if err == nil && len(res) == 0 {
		res, err = run("")
	}
	return res, err
}

var countries = map[string]string{
	"Brazil": "Brasil", "US": "EUA", "USA": "EUA", "UK": "Inglaterra", "Germany": "Alemanha", "France": "França", "Italy": "Itália",
	"Spain": "Espanha", "Portugal": "Portugal", "Japan": "Japão", "Netherlands": "Holanda", "Canada": "Canadá", "Sweden": "Suécia",
	"Mexico": "México", "Australia": "Austrália", "Argentina": "Argentina", "Jamaica": "Jamaica", "Switzerland": "Suíça",
	"Colombia": "Colômbia", "Cuba": "Cuba", "Belgium": "Bélgica", "Europe": "Europa",
}

func formatOf(formats []struct {
	Name         string   `json:"name"`
	Descriptions []string `json:"descriptions"`
}) string {
	for _, f := range formats {
		if f.Name != "Vinyl" && f.Name != "Flexi-disc" {
			continue
		}
		for _, d := range f.Descriptions {
			switch d {
			case "LP":
				return "LP"
			case `7"`:
				return "Compacto"
			case `10"`:
				return "10 polegadas"
			case `12"`:
				return "12 polegadas"
			}
		}
		return "LP"
	}
	return ""
}

// Release fetches a release and maps it to the vinyl schema. allowedGenres limits the
// genres to the pre-registered list (matched ignoring case and accents).
func (c *Client) Release(ctx context.Context, id int, allowedGenres []string) (map[string]any, error) {
	var r struct {
		Title    string   `json:"title"`
		Year     int      `json:"year"`
		Country  string   `json:"country"`
		MasterID int      `json:"master_id"`
		Genres   []string `json:"genres"`
		Styles   []string `json:"styles"`
		Notes    string   `json:"notes"`
		Artists  []struct {
			Name string `json:"name"`
		} `json:"artists"`
		Labels []struct {
			Name string `json:"name"`
		} `json:"labels"`
		Formats []struct {
			Name         string   `json:"name"`
			Descriptions []string `json:"descriptions"`
		} `json:"formats"`
		Images []struct {
			Type string `json:"type"`
			URI  string `json:"uri"`
		} `json:"images"`
		Tracklist []track `json:"tracklist"`
	}
	if err := c.get(ctx, "/releases/"+strconv.Itoa(id), nil, &r); err != nil {
		return nil, err
	}
	d := map[string]any{"title": r.Title, "discogs_id": strconv.Itoa(id), "image_source": "Discogs"}
	if t := formatTracklist(r.Tracklist); t != "" {
		d["tracklist"] = t
	}
	var artists []string
	for _, a := range r.Artists {
		artists = append(artists, cleanName(a.Name))
	}
	if len(artists) > 0 {
		d["artists"] = artists
	}
	if r.Year > 0 {
		d["pressing_year"] = r.Year
		d["release_year"] = r.Year
	}
	if r.MasterID > 0 { // the master release carries the original year
		var m struct {
			Year int `json:"year"`
		}
		if c.get(ctx, "/masters/"+strconv.Itoa(r.MasterID), nil, &m) == nil && m.Year > 0 {
			d["release_year"] = m.Year
			if r.Year > 0 {
				d["first_pressing"] = m.Year == r.Year
			}
		}
	}
	if len(r.Labels) > 0 {
		d["label"] = cleanName(r.Labels[0].Name)
	}
	if ct, ok := countries[r.Country]; ok {
		d["label_country"] = ct
	} else if r.Country != "" {
		d["label_country"] = r.Country
	}
	if f := formatOf(r.Formats); f != "" {
		d["format"] = f
	}
	// genres: styles are the most specific (MPB, Tropicalismo), then Discogs genres
	allowed := map[string]string{}
	for _, g := range allowedGenres {
		allowed[collections.Normalize(g)] = g
	}
	var genres []string
	seen := map[string]bool{}
	for _, g := range append(append([]string{}, r.Styles...), r.Genres...) {
		if a, ok := allowed[collections.Normalize(g)]; ok && !seen[a] && len(genres) < 3 {
			seen[a] = true
			genres = append(genres, a)
		}
	}
	if len(genres) > 0 {
		d["genres"] = genres
	}
	for _, im := range r.Images {
		if im.Type == "primary" && im.URI != "" {
			d["image_url"] = im.URI
			break
		}
	}
	if _, ok := d["image_url"]; !ok && len(r.Images) > 0 {
		d["image_url"] = r.Images[0].URI
	}
	return d, nil
}

// ---- wantlist and collection ----

type Want struct {
	ID      int      `json:"id"`
	Artist  string   `json:"artist"`
	Title   string   `json:"title"`
	Year    int      `json:"year,omitempty"`
	Label   string   `json:"label,omitempty"`
	Format  string   `json:"format,omitempty"`
	Genres  []string `json:"genres,omitempty"`
	Thumb   string   `json:"thumb,omitempty"`
	AddedAt string   `json:"added_at,omitempty"`
}

type WantPage struct {
	Items []Want `json:"items"`
	Page  int    `json:"page"`
	Pages int    `json:"pages"`
	Total int    `json:"total"`
}

func (c *Client) Wants(ctx context.Context, user string, page int) (*WantPage, error) {
	var r struct {
		Pagination struct {
			Page  int `json:"page"`
			Pages int `json:"pages"`
			Items int `json:"items"`
		} `json:"pagination"`
		Wants []struct {
			ID    int    `json:"id"`
			Added string `json:"date_added"`
			Basic struct {
				Title   string   `json:"title"`
				Year    int      `json:"year"`
				Thumb   string   `json:"thumb"`
				Cover   string   `json:"cover_image"`
				Genres  []string `json:"genres"`
				Artists []struct {
					Name string `json:"name"`
				} `json:"artists"`
				Labels []struct {
					Name string `json:"name"`
				} `json:"labels"`
				Formats []struct {
					Name         string   `json:"name"`
					Descriptions []string `json:"descriptions"`
				} `json:"formats"`
			} `json:"basic_information"`
		} `json:"wants"`
	}
	q := url.Values{"page": {strconv.Itoa(max(page, 1))}, "per_page": {"48"}, "sort": {"added"}, "sort_order": {"desc"}}
	if err := c.get(ctx, "/users/"+url.PathEscape(user)+"/wants", q, &r); err != nil {
		return nil, err
	}
	out := &WantPage{Items: []Want{}, Page: r.Pagination.Page, Pages: r.Pagination.Pages, Total: r.Pagination.Items}
	for _, w := range r.Wants {
		b := w.Basic
		x := Want{ID: w.ID, Title: b.Title, Year: b.Year, Thumb: b.Thumb, Genres: b.Genres, AddedAt: w.Added}
		if x.Thumb == "" {
			x.Thumb = b.Cover
		}
		var names []string
		for _, a := range b.Artists {
			names = append(names, cleanName(a.Name))
		}
		x.Artist = strings.Join(names, ", ")
		if len(b.Labels) > 0 {
			x.Label = cleanName(b.Labels[0].Name)
		}
		x.Format = formatOf(b.Formats)
		out.Items = append(out.Items, x)
	}
	return out, nil
}

// AddToCollection puts a release in the user's collection (folder 1, "Uncategorized"),
// unless it is already there. Returns "added" or "already".
func (c *Client) AddToCollection(ctx context.Context, user string, release int) (string, error) {
	u := "/users/" + url.PathEscape(user) + "/collection"
	var have struct {
		Releases []struct{ ID int } `json:"releases"`
	}
	if err := c.get(ctx, u+"/releases/"+strconv.Itoa(release), nil, &have); err != nil && !errors.Is(err, errNotFound) {
		return "", err
	}
	if len(have.Releases) > 0 {
		return "already", nil
	}
	if err := c.do(ctx, http.MethodPost, u+"/folders/1/releases/"+strconv.Itoa(release), nil, nil); err != nil {
		return "", err
	}
	return "added", nil
}

// RemoveFromWantlist deletes a release from the wantlist; reports whether it was there.
func (c *Client) RemoveFromWantlist(ctx context.Context, user string, release int) (bool, error) {
	err := c.do(ctx, http.MethodDelete, "/users/"+url.PathEscape(user)+"/wants/"+strconv.Itoa(release), nil, nil)
	if errors.Is(err, errNotFound) {
		return false, nil
	}
	return err == nil, err
}

// LabelImage looks a label up by name and returns its Discogs id and best image URL.
func (c *Client) LabelImage(ctx context.Context, name string) (int, string, error) {
	var r struct {
		Results []struct {
			ID    int    `json:"id"`
			Title string `json:"title"`
			Cover string `json:"cover_image"`
			Thumb string `json:"thumb"`
		} `json:"results"`
	}
	if err := c.get(ctx, "/database/search", url.Values{"type": {"label"}, "q": {name}, "per_page": {"10"}}, &r); err != nil {
		return 0, "", err
	}
	if len(r.Results) == 0 {
		return 0, "", errors.New("selo não encontrado no Discogs")
	}
	pick := r.Results[0]
	for _, x := range r.Results {
		if strings.EqualFold(cleanName(x.Title), name) {
			pick = x
			break
		}
	}
	var l struct {
		Images []struct {
			URI string `json:"uri"`
		} `json:"images"`
	}
	if err := c.get(ctx, "/labels/"+strconv.Itoa(pick.ID), nil, &l); err == nil && len(l.Images) > 0 && l.Images[0].URI != "" {
		return pick.ID, l.Images[0].URI, nil
	}
	for _, u := range []string{pick.Cover, pick.Thumb} {
		if u != "" && !strings.Contains(u, "spacer.gif") {
			return pick.ID, u, nil
		}
	}
	return pick.ID, "", errors.New("selo encontrado, mas sem imagem no Discogs")
}

// ---- tracklist ----

type track struct {
	Position string  `json:"position"`
	Title    string  `json:"title"`
	Duration string  `json:"duration"`
	Type     string  `json:"type_"`
	Sub      []track `json:"sub_tracks"`
}

var lineClean = strings.NewReplacer("|", "/", "\n", " ", "\r", " ")

// formatTracklist renders the tracks as lines "A1 | Title | 3:45" (position is empty when Discogs has none).
func formatTracklist(tracks []track) string {
	var lines []string
	var add func(ts []track)
	add = func(ts []track) {
		for _, t := range ts {
			if t.Type == "heading" {
				continue
			}
			if len(t.Sub) > 0 && t.Type == "index" {
				add(t.Sub)
				continue
			}
			title := strings.TrimSpace(lineClean.Replace(t.Title))
			if title == "" {
				continue
			}
			lines = append(lines, strings.TrimSpace(lineClean.Replace(t.Position))+" | "+title+" | "+strings.TrimSpace(t.Duration))
		}
	}
	add(tracks)
	return strings.Join(lines, "\n")
}

// Tracklist fetches only the track list of a release ("" when Discogs has none).
func (c *Client) Tracklist(ctx context.Context, id int) (string, error) {
	var r struct {
		Tracklist []track `json:"tracklist"`
	}
	if err := c.get(ctx, "/releases/"+strconv.Itoa(id), nil, &r); err != nil {
		return "", err
	}
	return formatTracklist(r.Tracklist), nil
}

// ArtistImage looks an artist (person or band) up by name and returns the best picture URL.
func (c *Client) ArtistImage(ctx context.Context, name string) (string, error) {
	var r struct {
		Results []struct {
			ID    int    `json:"id"`
			Title string `json:"title"`
			Cover string `json:"cover_image"`
		} `json:"results"`
	}
	if err := c.get(ctx, "/database/search", url.Values{"type": {"artist"}, "q": {name}, "per_page": {"10"}}, &r); err != nil {
		return "", err
	}
	for _, x := range r.Results { // exact name only: a wrong face is worse than none
		if !strings.EqualFold(cleanName(x.Title), strings.TrimSpace(name)) {
			continue
		}
		var a struct {
			Images []struct {
				URI  string `json:"uri"`
				Type string `json:"type"`
			} `json:"images"`
		}
		if err := c.get(ctx, "/artists/"+strconv.Itoa(x.ID), nil, &a); err == nil {
			for _, img := range a.Images {
				if img.Type == "primary" && img.URI != "" {
					return img.URI, nil
				}
			}
			if len(a.Images) > 0 && a.Images[0].URI != "" {
				return a.Images[0].URI, nil
			}
		}
		if x.Cover != "" && !strings.Contains(x.Cover, "spacer.gif") {
			return x.Cover, nil
		}
		break
	}
	return "", errNotFound
}
