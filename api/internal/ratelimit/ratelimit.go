// Package ratelimit paces calls to external services that limit requests per IP.
//
// A Limiter is shared by every caller of a service (single clicks, bulk buttons,
// background jobs), so the limit holds no matter how many requests are in flight:
// a lone request goes out at once (burst) and a sequence is spaced by the interval.
package ratelimit

import (
	"context"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Limiter struct {
	mu       sync.Mutex
	interval time.Duration // steady spacing between requests
	burst    int           // requests allowed back to back after a quiet period
	tat      time.Time     // theoretical arrival time of the next request (GCRA)
	now      func() time.Time
}

// New allows `burst` requests at once and then one every `interval`.
// Over any window W, at most burst + W/interval requests go out.
func New(interval time.Duration, burst int) *Limiter {
	if burst < 1 {
		burst = 1
	}
	return &Limiter{interval: interval, burst: burst, now: time.Now}
}

// Reserve books the next slot and returns how long the caller must wait for it.
func (l *Limiter) Reserve() time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if l.tat.Before(now) {
		l.tat = now
	}
	allowAt := l.tat.Add(-time.Duration(l.burst-1) * l.interval)
	l.tat = l.tat.Add(l.interval)
	if allowAt.After(now) {
		return allowAt.Sub(now)
	}
	return 0
}

// Wait blocks until the caller may send a request (or the context ends).
func (l *Limiter) Wait(ctx context.Context) error {
	return Sleep(ctx, l.Reserve())
}

// Sleep waits d or until the context is done.
func Sleep(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// RetryAfter parses a Retry-After header in seconds, falling back to def.
func RetryAfter(h string, def time.Duration) time.Duration {
	if n, err := strconv.Atoi(strings.TrimSpace(h)); err == nil && n > 0 && n <= 120 {
		return time.Duration(n) * time.Second
	}
	return def
}

// Service budgets, shared process-wide.
var (
	// Discogs: 60 requests/min per IP with a token (moving 60s window). 1.1s spacing
	// plus a burst of 3 keeps any 60s window at ~57, leaving room for other users of the IP.
	Discogs = New(1100*time.Millisecond, 3)
	// BrasilAPI publishes no number; 1 request/s is a polite, conservative pace.
	BrasilAPI = New(time.Second, 3)
	// Open Library covers: 100 ISBN lookups per 5 min per IP = one every 3s.
	OpenLibraryCovers = New(3*time.Second, 3)
	// Spotify does not publish its limits and punishes bursts; 1 request/s is conservative.
	Spotify = New(time.Second, 2)
)
