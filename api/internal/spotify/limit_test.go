package spotify

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"calm/api/internal/ratelimit"
)

func TestTooManyRequests(t *testing.T) {
	tests := []struct {
		name       string
		retryAfter string
		body       string
		refusals   int // 429 answers before a 200
		wantCalls  int
		wantErr    error
		wantBlock  time.Duration
	}{
		{name: "short wait is retried", retryAfter: "1", refusals: 1, wantCalls: 2},
		{name: "long wait blocks", retryAfter: "86400", refusals: 9, wantCalls: 1, wantErr: ErrRateLimited, wantBlock: 24 * time.Hour},
		{name: "quota is not retried", retryAfter: "5", body: `{"error":{"status":429,"reason":"QUOTA_EXCEEDED"}}`,
			refusals: 9, wantCalls: 1, wantErr: ErrQuota, wantBlock: 5 * time.Second},
		{name: "quota without header", body: `{"error":{"reason":"QUOTA_EXCEEDED"}}`,
			refusals: 9, wantCalls: 1, wantErr: ErrQuota, wantBlock: quotaBlock},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			calls := 0
			fake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/api/token" {
					_, _ = w.Write([]byte(`{"access_token":"t","expires_in":3600}`))
					return
				}
				calls++
				if calls <= tt.refusals {
					w.Header().Set("Retry-After", tt.retryAfter)
					w.WriteHeader(http.StatusTooManyRequests)
					_, _ = w.Write([]byte(tt.body))
					return
				}
				_, _ = w.Write([]byte(`{}`))
			}))
			defer fake.Close()
			c := New("id", "secret")
			c.API, c.Account, c.Limit = fake.URL, fake.URL, ratelimit.New(time.Millisecond, 100)

			_, err := c.Search(t.Context(), "x")
			if !errors.Is(err, tt.wantErr) || calls != tt.wantCalls {
				t.Fatalf("err = %v, calls = %d", err, calls)
			}
			if tt.wantErr == nil {
				return
			}
			var limit *LimitError
			if !errors.As(err, &limit) || (time.Until(limit.Until)-tt.wantBlock).Abs() > 2*time.Second {
				t.Fatalf("block = %v", err)
			}
			// nothing else goes out while blocked
			if _, err := c.Album(t.Context(), "a"); !errors.Is(err, tt.wantErr) || calls != tt.wantCalls {
				t.Fatalf("blocked: err = %v, calls = %d", err, calls)
			}
		})
	}
}
