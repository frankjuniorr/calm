package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"calm/api/internal/collections"
	"calm/api/internal/media"
	"calm/api/internal/ratelimit"
	"calm/api/internal/spotify"
	"calm/api/internal/store"
)

func TestSpotifyLifecycle(t *testing.T) {
	const albumID = "0123456789abcdefABCDEF"
	gone := false
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		album := `{"id":"` + albumID + `","name":"Blue Song","album_type":"album","release_date":"1970-01-01","artists":[{"name":"Nobody"}]}`
		switch {
		case r.URL.Path == "/api/token":
			_, _ = w.Write([]byte(`{"access_token":"t","expires_in":3600}`))
		case gone && strings.HasPrefix(r.URL.Path, "/albums/"):
			w.WriteHeader(404)
		case strings.HasPrefix(r.URL.Path, "/albums/"):
			_, _ = w.Write([]byte(album))
		case gone:
			_, _ = w.Write([]byte(`{"albums":{"items":[]}}`))
		default:
			_, _ = w.Write([]byte(`{"albums":{"items":[` + album + `]}}`))
		}
	}))
	defer fake.Close()

	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "calm.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	m, err := media.NewLocalFS(filepath.Join(dir, "media"))
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{st: st, media: m}
	s.spot.newClient = func(id, secret string) *spotify.Client {
		c := spotify.New(id, secret)
		c.API, c.Account, c.Limit = fake.URL, fake.URL, ratelimit.New(time.Millisecond, 100)
		return c
	}
	t.Setenv("CALM_SPOTIFY_CLIENT_ID", "id")
	t.Setenv("CALM_SPOTIFY_CLIENT_SECRET", "secret")

	it, err := st.Create(t.Context(), collections.Get("vinyl"), map[string]any{"title": "Blue Song", "artists": []string{"Nobody"}})
	if err != nil {
		t.Fatal(err)
	}
	cl, err := s.spotifyClient(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	check := func(want string) {
		t.Helper()
		got, err := st.Get(t.Context(), "vinyl", it.ID)
		if err != nil {
			t.Fatal(err)
		}
		link, err := s.checkRecord(t.Context(), cl, recordOf(got))
		if err != nil {
			t.Fatal(err)
		}
		if link.AlbumID != want {
			b, _ := json.Marshal(link)
			t.Fatalf("album = %s, want %q", b, want)
		}
	}
	check(albumID)
	check(albumID) // verified by id
	gone = true
	check("") // left the catalog
	gone = false
	check(albumID) // came back

	// deleting the record drops its link
	if _, _, err := st.Delete(t.Context(), "vinyl", it.ID); err != nil {
		t.Fatal(err)
	}
	if l, err := st.SpotifyLink(t.Context(), it.ID); err != nil || l != nil {
		t.Fatalf("link survived: %v %v", l, err)
	}
}

func TestSpotifySaveWhileBlocked(t *testing.T) {
	searches := 0
	fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/token" {
			_, _ = w.Write([]byte(`{"access_token":"t","expires_in":3600}`))
			return
		}
		searches++
		w.Header().Set("Retry-After", "86400")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer fake.Close()

	st, err := store.Open(filepath.Join(t.TempDir(), "calm.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	start := func() *Server {
		s := &Server{st: st}
		s.spot.newClient = func(id, secret string) *spotify.Client {
			c := spotify.New(id, secret)
			c.API, c.Account, c.Limit = fake.URL, fake.URL, ratelimit.New(time.Millisecond, 100)
			return c
		}
		s.restoreSpotifyBlock(t.Context())
		return s
	}
	save := func(s *Server) {
		t.Helper()
		w := httptest.NewRecorder()
		body := strings.NewReader(`{"client_id":"id","client_secret":"secret"}`)
		s.spotifySave(w, httptest.NewRequest(http.MethodPut, "/settings/spotify", body))
		if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "tente de novo em 24 h") {
			t.Fatalf("save = %d %s", w.Code, w.Body)
		}
	}
	save(start())
	if st.Setting(t.Context(), spotifySecretKey) != "secret" {
		t.Fatal("credentials not saved")
	}
	// after a restart the block still holds: no new request
	s := start()
	if s.blockedUntil() == nil {
		t.Fatal("block lost")
	}
	save(s)
	if searches != 1 {
		t.Fatalf("searches = %d, want 1", searches)
	}
}
