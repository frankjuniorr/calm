package server

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"calm/api/internal/collections"
	"calm/api/internal/spotify"
	"calm/api/internal/store"

	"github.com/go-chi/chi/v5"
)

const (
	spotifyIDKey     = "spotify_client_id"
	spotifySecretKey = "spotify_client_secret" //nolint:gosec // G101: name of the settings row, not a secret
	// found albums are verified again after this long, to notice the ones that left Spotify
	spotifyStale = 90 * 24 * time.Hour
	// records not found are searched again only after this long, to spare the quota
	spotifyRetryMissing = 7 * 24 * time.Hour
	spotifyBlockKey     = "spotify_blocked_until"
)

type spotifyState struct {
	mu     sync.Mutex
	client *spotify.Client // cached to reuse the access token
	job    spotifyJob
	gate   spotify.Gate // shared by every client: the quota belongs to the developer account
	// newClient is replaced in tests
	newClient func(id, secret string) *spotify.Client
}

type spotifyJob struct {
	Running bool   `json:"running"`
	Total   int    `json:"total"`
	Done    int    `json:"done"`
	Found   int    `json:"found"`
	Missing int    `json:"missing"`
	Error   string `json:"error,omitempty"`
}

func (s *Server) routeSpotify(r chi.Router) {
	r.Get("/settings/spotify", s.spotifyStatus)
	r.Put("/settings/spotify", s.spotifySave)
	r.Delete("/settings/spotify", s.spotifyRemove)
	r.Get("/spotify/links", s.spotifyLinks)
	r.Get("/spotify/refresh", s.spotifyProgress)
	r.Post("/spotify/refresh", s.spotifyRefresh)
	r.Route("/spotify/items/{id}", func(r chi.Router) {
		r.Post("/check", s.spotifyCheck)
		r.Get("/candidates", s.spotifyCandidates)
		r.Put("/", s.spotifyLink)
		r.Delete("/", s.spotifyUnlink)
	})
}

// spotifyCredentials: what was saved in the UI wins over the environment.
func (s *Server) spotifyCredentials(ctx context.Context) (id, secret, source string) {
	if id, secret = s.st.Setting(ctx, spotifyIDKey), s.st.Setting(ctx, spotifySecretKey); id != "" && secret != "" {
		return id, secret, "settings"
	}
	if id, secret = os.Getenv("CALM_SPOTIFY_CLIENT_ID"), os.Getenv("CALM_SPOTIFY_CLIENT_SECRET"); id != "" && secret != "" {
		return id, secret, "env"
	}
	return "", "", ""
}

// restoreSpotifyBlock keeps a block across restarts, so that a redeploy does not call
// Spotify before the time it asked for.
func (s *Server) restoreSpotifyBlock(ctx context.Context) {
	at, kind, _ := strings.Cut(s.st.Setting(ctx, spotifyBlockKey), " ")
	if until, err := time.Parse(time.RFC3339, at); err == nil {
		s.spot.gate.Block(until, kind == "quota")
	}
	s.spot.gate.OnBlock = func(until time.Time, quota bool) {
		v := until.UTC().Format(time.RFC3339)
		if quota {
			v += " quota"
		}
		if err := s.st.SetSetting(context.Background(), spotifyBlockKey, v); err != nil {
			slog.Warn("spotify block not saved", "err", err)
		}
	}
}

func (s *Server) newSpotifyClient(id, secret string) *spotify.Client {
	c := s.spot.newClient(id, secret)
	c.Gate = &s.spot.gate
	return c
}

// blockedUntil is nil when Spotify is accepting requests.
func (s *Server) blockedUntil() *time.Time {
	var limit *spotify.LimitError
	if errors.As(s.spot.gate.Err(), &limit) {
		return &limit.Until
	}
	return nil
}

func (s *Server) spotifyClient(ctx context.Context) (*spotify.Client, error) {
	id, secret, _ := s.spotifyCredentials(ctx)
	if id == "" {
		return nil, spotify.ErrNoCredentials
	}
	s.spot.mu.Lock()
	defer s.spot.mu.Unlock()
	if c := s.spot.client; c == nil || c.ID != id || c.Secret != secret {
		s.spot.client = s.newSpotifyClient(id, secret)
	}
	return s.spot.client, nil
}

func spotifyFail(w http.ResponseWriter, err error) {
	code := http.StatusBadGateway
	var limit *spotify.LimitError
	switch {
	case errors.As(err, &limit):
		code = http.StatusTooManyRequests
		w.Header().Set("Retry-After", strconv.Itoa(max(int(time.Until(limit.Until).Seconds()), 1)))
	case errors.Is(err, spotify.ErrNoCredentials):
		code = http.StatusPreconditionFailed
	case errors.Is(err, store.ErrNotFound):
		code = http.StatusNotFound
	}
	fail(w, code, err)
}

func (s *Server) spotifyStatus(w http.ResponseWriter, r *http.Request) {
	id, _, src := s.spotifyCredentials(r.Context())
	writeJSON(w, 200, map[string]any{"configured": id != "", "source": src, "blocked_until": s.blockedUntil()})
}

// spotifySave tests the credentials (token and one search) before storing them.
func (s *Server) spotifySave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID     string `json:"client_id"`
		Secret string `json:"client_secret"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	id, secret := strings.TrimSpace(body.ID), strings.TrimSpace(body.Secret)
	if id == "" || secret == "" {
		fail(w, 400, errors.New("informe o Client ID e o Client Secret"))
		return
	}
	cl := s.newSpotifyClient(id, secret)
	if err := cl.Check(r.Context()); err != nil {
		spotifyFail(w, err)
		return
	}
	// the token proves the credentials; the search catches refusals of the app itself
	warning := ""
	if _, err := cl.Search(r.Context(), "album:test"); errors.Is(err, spotify.ErrRateLimited) {
		warning = "Credenciais válidas e salvas, mas " + err.Error() + "."
	} else if err != nil {
		fail(w, 422, err)
		return
	}
	for k, v := range map[string]string{spotifyIDKey: id, spotifySecretKey: secret} {
		if err := s.st.SetSetting(r.Context(), k, v); err != nil {
			fail(w, 500, err)
			return
		}
	}
	writeJSON(w, 200, map[string]any{"configured": true, "source": "settings", "warning": warning})
}

func (s *Server) spotifyRemove(w http.ResponseWriter, r *http.Request) {
	for _, k := range []string{spotifyIDKey, spotifySecretKey, spotifyBlockKey} {
		if err := s.st.SetSetting(r.Context(), k, ""); err != nil {
			fail(w, 500, err)
			return
		}
	}
	s.spot.gate.Reset() // the next credentials may belong to another account
	w.WriteHeader(http.StatusNoContent)
}

// record is what identifies a vinyl on Spotify.
type record struct {
	id, title string
	artists   []string
	year      int
}

func recordOf(it *store.Item) record {
	rec := record{id: it.ID}
	rec.title, _ = it.Data["title"].(string)
	switch v := it.Data["artists"].(type) {
	case []string:
		rec.artists = v
	case []any:
		for _, x := range v {
			if a, ok := x.(string); ok {
				rec.artists = append(rec.artists, a)
			}
		}
	}
	switch y := it.Data["release_year"].(type) {
	case float64:
		rec.year = int(y)
	case int:
		rec.year = y
	}
	return rec
}

func (rec record) query() string {
	return collections.Normalize(rec.title + "|" + strings.Join(rec.artists, ";"))
}

// current drops a link made for a title/artist that has since been edited.
// Links chosen by hand are always kept.
func current(l *store.SpotifyLink, rec record) *store.SpotifyLink {
	if l == nil || (!l.Manual && l.Query != rec.query()) {
		return nil
	}
	return l
}

// checkRecord verifies a linked album still exists, or searches for one.
func (s *Server) checkRecord(ctx context.Context, cl *spotify.Client, rec record) (store.SpotifyLink, error) {
	stored, err := s.st.SpotifyLink(ctx, rec.id)
	if err != nil {
		return store.SpotifyLink{}, err
	}
	link := store.SpotifyLink{ItemID: rec.id, Query: rec.query()}
	if stored != nil {
		link.Rejected = stored.Rejected
	}
	if l := current(stored, rec); l != nil && l.AlbumID != "" {
		switch _, err := cl.Album(ctx, l.AlbumID); {
		case err == nil:
			link.AlbumID, link.Manual = l.AlbumID, l.Manual
		case !errors.Is(err, spotify.ErrNotFound):
			return link, err
		}
	}
	if link.AlbumID == "" && rec.title != "" && len(rec.artists) > 0 {
		found, err := cl.Candidates(ctx, rec.title, rec.artists)
		if err != nil {
			return link, err
		}
		if a := spotify.Pick(rec.title, rec.artists, rec.year, found, strings.Split(link.Rejected, ",")); a != nil {
			link.AlbumID = a.ID
		}
	}
	link.CheckedAt = time.Now().UTC()
	return link, s.st.SaveSpotifyLink(ctx, link)
}

// spotifyAfterSave checks a new or edited record in the background.
func (s *Server) spotifyAfterSave(it *store.Item) {
	if it.Collection != "vinyl" {
		return
	}
	cl, err := s.spotifyClient(context.Background())
	if err != nil {
		return // not configured
	}
	rec := recordOf(it)
	if l, err := s.st.SpotifyLink(context.Background(), rec.id); err != nil || current(l, rec) != nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		if _, err := s.checkRecord(ctx, cl, rec); err != nil {
			slog.Warn("spotify check", "id", rec.id, "err", err)
		}
	}()
}

func (s *Server) spotifyRecords(ctx context.Context) ([]record, map[string]store.SpotifyLink, error) {
	items, err := s.st.All(ctx, collections.Get("vinyl"))
	if err != nil {
		return nil, nil, err
	}
	links, err := s.st.SpotifyLinks(ctx)
	if err != nil {
		return nil, nil, err
	}
	recs := make([]record, len(items))
	for i, it := range items {
		recs[i] = recordOf(it)
	}
	return recs, links, nil
}

// spotifyLinks reports every checked record plus how many wait for each kind of refresh.
func (s *Server) spotifyLinks(w http.ResponseWriter, r *http.Request) {
	recs, links, err := s.spotifyRecords(r.Context())
	if err != nil {
		fail(w, 500, err)
		return
	}
	out := map[string]store.SpotifyLink{}
	counts := map[string]int{"found": 0, "missing": 0, "unchecked": 0, "stale": 0, "retry": 0}
	for _, rec := range recs {
		var stored *store.SpotifyLink
		if l, ok := links[rec.id]; ok {
			stored = &l
		}
		l := current(stored, rec)
		if l == nil {
			counts["unchecked"]++
			continue
		}
		out[rec.id] = *l
		switch l.AlbumID {
		case "":
			counts["missing"]++
			if time.Since(l.CheckedAt) > spotifyRetryMissing {
				counts["retry"]++
			}
		default:
			counts["found"]++
			if time.Since(l.CheckedAt) > spotifyStale {
				counts["stale"]++
			}
		}
	}
	id, _, _ := s.spotifyCredentials(r.Context())
	writeJSON(w, 200, map[string]any{"configured": id != "", "links": out, "counts": counts, "blocked_until": s.blockedUntil()})
}

func (s *Server) spotifyProgress(w http.ResponseWriter, _ *http.Request) {
	s.spot.mu.Lock()
	defer s.spot.mu.Unlock()
	writeJSON(w, 200, s.spot.job)
}

// spotifyRefresh starts a background job. scope "pending" (default) searches the records
// never checked or not found a while ago; "stale" verifies the ones found long ago.
func (s *Server) spotifyRefresh(w http.ResponseWriter, r *http.Request) {
	cl, err := s.spotifyClient(r.Context())
	if err != nil {
		spotifyFail(w, err)
		return
	}
	recs, links, err := s.spotifyRecords(r.Context())
	if err != nil {
		fail(w, 500, err)
		return
	}
	if err := s.spot.gate.Err(); err != nil {
		spotifyFail(w, err)
		return
	}
	stale := r.URL.Query().Get("scope") == "stale"
	var todo []record
	for _, rec := range recs {
		var stored *store.SpotifyLink
		if l, ok := links[rec.id]; ok {
			stored = &l
		}
		l := current(stored, rec)
		found := l != nil && l.AlbumID != ""
		if (stale && found && time.Since(l.CheckedAt) > spotifyStale) || (!stale && !found && (l == nil || time.Since(l.CheckedAt) > spotifyRetryMissing)) {
			todo = append(todo, rec)
		}
	}
	s.spot.mu.Lock()
	defer s.spot.mu.Unlock()
	if !s.spot.job.Running {
		s.spot.job = spotifyJob{Running: len(todo) > 0, Total: len(todo)}
		if len(todo) > 0 {
			go s.runSpotifyJob(cl, todo)
		}
	}
	writeJSON(w, http.StatusAccepted, s.spot.job)
}

func (s *Server) runSpotifyJob(cl *spotify.Client, todo []record) {
	failures := 0
	for _, rec := range todo {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		link, err := s.checkRecord(ctx, cl, rec)
		cancel()
		s.spot.mu.Lock()
		s.spot.job.Done++
		switch {
		case err != nil:
			slog.Warn("spotify check", "id", rec.id, "err", err)
			s.spot.job.Error = err.Error()
			failures++
		case link.AlbumID == "":
			s.spot.job.Missing++
			failures = 0
		default:
			s.spot.job.Found++
			failures = 0
		}
		s.spot.mu.Unlock()
		// stop instead of hammering a service that is refusing us
		if errors.Is(err, spotify.ErrRateLimited) || errors.Is(err, spotify.ErrBadCredentials) || failures >= 5 {
			break
		}
	}
	s.spot.mu.Lock()
	s.spot.job.Running = false
	s.spot.mu.Unlock()
}

// spotifyTarget loads the vinyl and the client shared by the per-item handlers.
func (s *Server) spotifyTarget(w http.ResponseWriter, r *http.Request) (*spotify.Client, record, bool) {
	cl, err := s.spotifyClient(r.Context())
	if err != nil {
		spotifyFail(w, err)
		return nil, record{}, false
	}
	it, err := s.st.Get(r.Context(), "vinyl", chi.URLParam(r, "id"))
	if err != nil {
		s.storeErr(w, err)
		return nil, record{}, false
	}
	return cl, recordOf(it), true
}

func (s *Server) spotifyCheck(w http.ResponseWriter, r *http.Request) {
	cl, rec, ok := s.spotifyTarget(w, r)
	if !ok {
		return
	}
	link, err := s.checkRecord(r.Context(), cl, rec)
	if err != nil {
		spotifyFail(w, err)
		return
	}
	writeJSON(w, 200, link)
}

func (s *Server) spotifyCandidates(w http.ResponseWriter, r *http.Request) {
	cl, rec, ok := s.spotifyTarget(w, r)
	if !ok {
		return
	}
	found, err := cl.Candidates(r.Context(), rec.title, rec.artists)
	if err != nil {
		spotifyFail(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"results": found})
}

// spotifyLink stores the album the user chose (candidate or pasted link).
func (s *Server) spotifyLink(w http.ResponseWriter, r *http.Request) {
	cl, rec, ok := s.spotifyTarget(w, r)
	if !ok {
		return
	}
	var body struct {
		URL string `json:"url"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	id, valid := spotify.ParseAlbumID(body.URL)
	if !valid {
		fail(w, 400, errors.New("cole o link de um álbum do Spotify"))
		return
	}
	// while blocked the link is saved unverified: the embed player does not use the API,
	// and the periodic recheck drops it later if the album does not exist
	if _, err := cl.Album(r.Context(), id); err != nil && !errors.Is(err, spotify.ErrRateLimited) {
		spotifyFail(w, err)
		return
	}
	link := store.SpotifyLink{ItemID: rec.id, AlbumID: id, Manual: true, Query: rec.query(), CheckedAt: time.Now().UTC()}
	if err := s.st.SaveSpotifyLink(r.Context(), link); err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 200, link)
}

// spotifyUnlink is "this is not my record": the album is remembered so no refresh brings it back.
func (s *Server) spotifyUnlink(w http.ResponseWriter, r *http.Request) {
	_, rec, ok := s.spotifyTarget(w, r)
	if !ok {
		return
	}
	stored, err := s.st.SpotifyLink(r.Context(), rec.id)
	if err != nil {
		fail(w, 500, err)
		return
	}
	link := store.SpotifyLink{ItemID: rec.id, Query: rec.query(), CheckedAt: time.Now().UTC()}
	if stored != nil {
		rejected := strings.FieldsFunc(stored.Rejected, func(c rune) bool { return c == ',' })
		if stored.AlbumID != "" && !slices.Contains(rejected, stored.AlbumID) {
			rejected = append(rejected, stored.AlbumID)
		}
		link.Rejected = strings.Join(rejected, ",")
	}
	if err := s.st.SaveSpotifyLink(r.Context(), link); err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 200, link)
}
