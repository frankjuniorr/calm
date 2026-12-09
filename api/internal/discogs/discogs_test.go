package discogs

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"calm/api/internal/ratelimit"
)

func TestRetriesAfter429(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			w.Header().Set("Retry-After", "1")
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		w.Write([]byte(`{"username":"tester"}`))
	}))
	defer srv.Close()
	c := &Client{Token: "t", HTTP: srv.Client(), Base: srv.URL, Limit: ratelimit.New(time.Millisecond, 5)}
	start := time.Now()
	user, err := c.Identity(context.Background())
	if err != nil || user != "tester" {
		t.Fatalf("Identity = %q, %v", user, err)
	}
	if calls.Load() != 2 {
		t.Errorf("calls = %d; want 2 (one 429, one retry)", calls.Load())
	}
	if time.Since(start) < 900*time.Millisecond {
		t.Errorf("did not honor Retry-After")
	}
}

func TestUsesLimiter(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(`{}`)) }))
	defer srv.Close()
	c := &Client{Token: "t", HTTP: srv.Client(), Base: srv.URL, Limit: ratelimit.New(150*time.Millisecond, 1)}
	start := time.Now()
	for i := 0; i < 3; i++ {
		if _, err := c.Identity(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if d := time.Since(start); d < 280*time.Millisecond {
		t.Errorf("3 calls took %v; the limiter should space them by 150ms", d)
	}
}
