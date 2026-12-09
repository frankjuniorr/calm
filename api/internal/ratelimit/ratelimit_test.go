package ratelimit

import (
	"context"
	"testing"
	"time"
)

// fake clock: Reserve never sleeps, so the schedule can be checked exactly
func withClock(l *Limiter, t *time.Time) *Limiter {
	l.now = func() time.Time { return *t }
	return l
}

func TestBurstThenInterval(t *testing.T) {
	clock := time.Unix(0, 0)
	l := withClock(New(time.Second, 3), &clock)
	var waits []time.Duration
	for i := 0; i < 6; i++ {
		waits = append(waits, l.Reserve())
	}
	want := []time.Duration{0, 0, 0, time.Second, 2 * time.Second, 3 * time.Second}
	for i := range want {
		if waits[i] != want[i] {
			t.Errorf("request %d waits %v; want %v (all: %v)", i, waits[i], want[i], waits)
		}
	}
}

func TestQuietPeriodRestoresBurst(t *testing.T) {
	clock := time.Unix(0, 0)
	l := withClock(New(time.Second, 2), &clock)
	l.Reserve()
	l.Reserve()
	clock = clock.Add(10 * time.Second) // long pause
	if w := l.Reserve(); w != 0 {
		t.Errorf("after a pause the first request should go at once, waited %v", w)
	}
	if w := l.Reserve(); w != 0 {
		t.Errorf("burst should be available again, waited %v", w)
	}
}

func TestWindowNeverExceeded(t *testing.T) {
	// Discogs budget: simulate 200 back-to-back requests and check every 60s window
	clock := time.Unix(0, 0)
	l := withClock(New(1100*time.Millisecond, 3), &clock)
	var sent []time.Time
	for i := 0; i < 200; i++ {
		sent = append(sent, clock.Add(l.Reserve()))
	}
	for i := range sent {
		n := 0
		for _, s := range sent[i:] {
			if s.Sub(sent[i]) < time.Minute {
				n++
			}
		}
		if n > 60 {
			t.Fatalf("%d requests within 60s starting at request %d", n, i)
		}
	}
}

func TestWaitHonorsContext(t *testing.T) {
	l := New(time.Hour, 1)
	l.Reserve() // the next slot is an hour away
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if err := l.Wait(ctx); err == nil {
		t.Error("Wait should give up when the context ends")
	}
}
