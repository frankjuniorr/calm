// Package spotify is a small client for the Spotify Web API (client credentials flow),
// used to find the album of a vinyl record. CALM never logs a user in: playback happens
// in Spotify's own embed, in the browser.
package spotify

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"calm/api/internal/ratelimit"
)

var (
	ErrNoCredentials  = errors.New("integração com o Spotify não configurada")
	ErrBadCredentials = errors.New("spotify: Client ID ou Client Secret inválido")
	ErrNotFound       = errors.New("spotify: álbum não encontrado")
	ErrQuota          = errors.New("spotify: cota de requisições esgotada, tente mais tarde")
)

type Client struct {
	ID, Secret   string
	HTTP         *http.Client
	API, Account string
	Limit        *ratelimit.Limiter // nil = the shared Spotify budget
	Gate         *Gate              // blocks requests after a 429

	mu      sync.Mutex
	token   string
	expires time.Time
}

func New(id, secret string) *Client {
	return &Client{ID: id, Secret: secret, HTTP: &http.Client{Timeout: 15 * time.Second},
		API: "https://api.spotify.com/v1", Account: "https://accounts.spotify.com", Gate: &Gate{}}
}

type Album struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Artists []string `json:"artists"`
	Year    string   `json:"year,omitempty"`
	Type    string   `json:"type,omitempty"` // album, single, compilation
	Tracks  int      `json:"tracks,omitempty"`
	Thumb   string   `json:"thumb,omitempty"`
	URL     string   `json:"url"`
}

type apiAlbum struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Type    string `json:"album_type"`
	Date    string `json:"release_date"`
	Tracks  int    `json:"total_tracks"`
	Artists []struct {
		Name string `json:"name"`
	} `json:"artists"`
	Images []struct {
		URL string `json:"url"`
	} `json:"images"`
}

func (a apiAlbum) album() Album {
	out := Album{ID: a.ID, Name: a.Name, Type: a.Type, Tracks: a.Tracks, URL: "https://open.spotify.com/album/" + a.ID}
	if len(a.Date) >= 4 {
		out.Year = a.Date[:4]
	}
	for _, x := range a.Artists {
		out.Artists = append(out.Artists, x.Name)
	}
	if n := len(a.Images); n > 0 {
		out.Thumb = a.Images[n-1].URL // smallest one
	}
	return out
}

// Check validates the credentials by requesting a token.
func (c *Client) Check(ctx context.Context) error {
	_, err := c.accessToken(ctx)
	return err
}

func (c *Client) accessToken(ctx context.Context) (string, error) {
	if c.ID == "" || c.Secret == "" {
		return "", ErrNoCredentials
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.token != "" && time.Now().Before(c.expires) {
		return c.token, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Account+"/api/token",
		strings.NewReader("grant_type=client_credentials"))
	if err != nil {
		return "", err
	}
	req.SetBasicAuth(c.ID, c.Secret)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return "", fmt.Errorf("spotify: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusBadRequest || resp.StatusCode == http.StatusUnauthorized {
		return "", ErrBadCredentials
	}
	if resp.StatusCode == http.StatusTooManyRequests {
		// the accounts service is separate: do not close the Web API gate for it
		return "", &LimitError{Until: time.Now().Add(max(retryAfter(resp.Header), time.Second))}
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("spotify: HTTP %d ao autenticar", resp.StatusCode)
	}
	var t struct {
		Token     string `json:"access_token"`
		ExpiresIn int    `json:"expires_in"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(&t); err != nil {
		return "", fmt.Errorf("spotify: %w", err)
	}
	c.token, c.expires = t.Token, time.Now().Add(time.Duration(t.ExpiresIn-60)*time.Second)
	return c.token, nil
}

func (c *Client) get(ctx context.Context, path string, q url.Values, out any) error {
	tok, err := c.accessToken(ctx)
	if err != nil {
		return err
	}
	u := c.API + path
	if len(q) > 0 {
		u += "?" + q.Encode()
	}
	limit := c.Limit
	if limit == nil {
		limit = ratelimit.Spotify
	}
	for attempt := 0; ; attempt++ {
		if err := c.Gate.Err(); err != nil {
			return err
		}
		if err := limit.Wait(ctx); err != nil {
			return err
		}
		// another request may have been refused while this one waited
		if err := c.Gate.Err(); err != nil {
			return err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
		if err != nil {
			return err
		}
		req.Header.Set("Authorization", "Bearer "+tok)
		resp, err := c.HTTP.Do(req)
		if err != nil {
			return fmt.Errorf("spotify: %w", err)
		}
		body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		resp.Body.Close()
		if err != nil {
			return fmt.Errorf("spotify: %w", err)
		}
		switch resp.StatusCode {
		case http.StatusOK:
			return json.Unmarshal(body, out)
		case http.StatusNotFound:
			return ErrNotFound
		case http.StatusTooManyRequests:
			wait := retryAfter(resp.Header)
			if quotaExceeded(body) { // retrying does not help
				if wait == 0 {
					wait = quotaBlock
				}
				return c.block(path, wait, true)
			}
			if wait == 0 {
				wait = time.Second
			}
			if attempt >= maxRetries || wait > maxInlineWait {
				if attempt >= maxRetries {
					wait = max(wait, maxInlineWait)
				}
				return c.block(path, wait, false)
			}
			slog.Warn("spotify rate limited, waiting", "path", path, "wait", wait)
			if err := ratelimit.Sleep(ctx, wait); err != nil {
				return err
			}
		default:
			// Spotify explains refusals (e.g. the app owner has no Premium) in the body
			var e struct {
				Error struct {
					Message string `json:"message"`
				} `json:"error"`
			}
			msg := strings.TrimSpace(string(body[:min(len(body), 200)]))
			if json.Unmarshal(body, &e) == nil && e.Error.Message != "" {
				msg = e.Error.Message
			}
			return fmt.Errorf("spotify: HTTP %d: %s", resp.StatusCode, msg)
		}
	}
}

func (c *Client) block(path string, wait time.Duration, quota bool) error {
	until := time.Now().Add(wait)
	c.Gate.Block(until, quota)
	slog.Warn("spotify refused requests, blocking", "path", path, "wait", wait, "quota", quota)
	return &LimitError{Until: until, Quota: quota}
}

// Search returns up to 10 albums for the query (10 is the API maximum).
func (c *Client) Search(ctx context.Context, query string) ([]Album, error) {
	var r struct {
		Albums struct {
			Items []apiAlbum `json:"items"`
		} `json:"albums"`
	}
	if err := c.get(ctx, "/search", url.Values{"type": {"album"}, "limit": {"10"}, "q": {query}}, &r); err != nil {
		return nil, err
	}
	out := []Album{}
	for _, a := range r.Albums.Items {
		if a.ID != "" {
			out = append(out, a.album())
		}
	}
	return out, nil
}

// Album fetches one album; ErrNotFound means it left the catalog.
func (c *Client) Album(ctx context.Context, id string) (Album, error) {
	var a apiAlbum
	if err := c.get(ctx, "/albums/"+url.PathEscape(id), nil, &a); err != nil {
		return Album{}, err
	}
	return a.album(), nil
}
