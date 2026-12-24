package media

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
)

func TestPublicAddress(t *testing.T) {
	for ip, want := range map[string]bool{
		"8.8.8.8": true, "2606:4700::1111": true,
		"127.0.0.1": false, "::1": false, "10.1.2.3": false, "172.16.0.1": false, "192.168.1.1": false,
		"169.254.169.254": false, "100.64.0.1": false, "0.0.0.0": false, "fd00::1": false,
		"fe80::1": false, "::ffff:192.168.1.1": false, "224.0.0.1": false,
	} {
		if got := public(netip.MustParseAddr(ip)); got != want {
			t.Errorf("public(%s) = %v, want %v", ip, got, want)
		}
	}
}

func TestFetchInternalHosts(t *testing.T) {
	internal := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("picture"))
	}))
	defer internal.Close()
	byName := strings.Replace(internal.URL, "127.0.0.1", "localhost", 1)
	redirect := httptest.NewServer(http.RedirectHandler(byName, http.StatusFound))
	defer redirect.Close()

	tests := []struct {
		name, allowed, url string
		ok                 bool
	}{
		{"private IP refused", "", internal.URL, false},
		{"name resolving inside refused", "", byName, false},
		{"allowed host", "nas.example, 127.0.0.1", internal.URL, true},
		{"redirect to a host not allowed", "127.0.0.1", redirect.URL, false},
		{"redirect between allowed hosts", "127.0.0.1,LOCALHOST", redirect.URL, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv(AllowedHostsEnv, tt.allowed)
			fetchClient.CloseIdleConnections() // a kept connection would skip the check
			rc, err := Fetch(tt.url)
			if !tt.ok {
				if !errors.Is(err, errPrivateAddress) {
					t.Fatalf("err = %v, want %v", err, errPrivateAddress)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			defer rc.Close()
			if body, _ := io.ReadAll(rc); string(body) != "picture" {
				t.Fatalf("body = %q", body)
			}
		})
	}
}
