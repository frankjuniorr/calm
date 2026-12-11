package spotify

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Spotify answers 429 both for the short-window rate limit and for the quota of the
// developer account (body with "reason": "QUOTA_EXCEEDED"). Either way, nothing may be
// sent before Retry-After has passed.
// https://developer.spotify.com/personal/documentation/web-api/concepts/rate-limits-personal

// ErrRateLimited matches every LimitError; ErrQuota only the quota ones.
var ErrRateLimited = errors.New("spotify: limite de requisições atingido")

const (
	maxRetries = 3
	// a longer wait is not worth holding the caller: block and report it instead
	maxInlineWait = 30 * time.Second
	// block applied when the answer does not say for how long
	quotaBlock = time.Hour
)

// LimitError says that Spotify is refusing requests until Until.
type LimitError struct {
	Until time.Time
	Quota bool
}

func (e *LimitError) Error() string {
	base := ErrRateLimited
	if e.Quota {
		base = ErrQuota
	}
	return fmt.Sprintf("%s, tente de novo em %s", base, humanWait(time.Until(e.Until)))
}

func (e *LimitError) Is(target error) bool {
	return target == ErrRateLimited || (e.Quota && target == ErrQuota)
}

func humanWait(d time.Duration) string {
	if d <= time.Minute {
		return fmt.Sprintf("%d s", max(int((d+time.Second-1)/time.Second), 1))
	}
	m := int((d + time.Minute - 1) / time.Minute)
	if m < 60 {
		return fmt.Sprintf("%d min", m)
	}
	return fmt.Sprintf("%d h %02d min", m/60, m%60)
}

// Gate remembers a block so that no request goes out while it lasts. It is shared by
// every client of the process. The zero value is open.
type Gate struct {
	mu    sync.Mutex
	until time.Time
	quota bool
	// OnBlock, if set before use, is told about new blocks (to persist them).
	OnBlock func(until time.Time, quota bool)
}

// Block closes the gate until the given instant.
func (g *Gate) Block(until time.Time, quota bool) {
	g.mu.Lock()
	longer := until.After(g.until)
	if longer {
		g.until, g.quota = until, quota
	}
	g.mu.Unlock()
	if longer && g.OnBlock != nil {
		g.OnBlock(until, quota)
	}
}

// Reset opens the gate.
func (g *Gate) Reset() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.until, g.quota = time.Time{}, false
}

// Err returns a *LimitError while the gate is closed.
func (g *Gate) Err() error {
	g.mu.Lock()
	defer g.mu.Unlock()
	if !time.Now().Before(g.until) {
		return nil
	}
	return &LimitError{Until: g.until, Quota: g.quota}
}

// retryAfter reads the header in seconds; 0 when missing or invalid.
func retryAfter(h http.Header) time.Duration {
	n, err := strconv.Atoi(strings.TrimSpace(h.Get("Retry-After")))
	if err != nil || n <= 0 {
		return 0
	}
	return time.Duration(n) * time.Second
}

func quotaExceeded(body []byte) bool {
	var e struct {
		Error struct {
			Reason string `json:"reason"`
		} `json:"error"`
	}
	return json.Unmarshal(body, &e) == nil && e.Error.Reason == "QUOTA_EXCEEDED"
}
