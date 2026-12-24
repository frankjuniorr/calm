package media

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"strings"
	"syscall"
	"time"
)

// AllowedHostsEnv lists, comma separated, the hosts of the private network that pictures
// may be downloaded from (names or IPs as written in the URL). Public hosts never need it.
const AllowedHostsEnv = "CALM_IMAGE_ALLOWED_HOSTS"

var errPrivateAddress = errors.New("endereço da rede interna não permitido (veja " + AllowedHostsEnv + ")")

// carrier-grade NAT (used by Tailscale) and "this network": not covered by IsPrivate.
var reserved = []netip.Prefix{netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("0.0.0.0/8")}

func public(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	for _, p := range reserved {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}

func allowedHost(host string) bool {
	for _, h := range strings.Split(os.Getenv(AllowedHostsEnv), ",") {
		if h = strings.TrimSpace(h); h != "" && strings.EqualFold(h, host) {
			return true
		}
	}
	return false
}

// dialPublic refuses private addresses unless the host is allowed. The check runs on the
// resolved IP of every connection, so redirects and DNS names pointing inside are covered.
func dialPublic(ctx context.Context, network, address string) (net.Conn, error) {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return nil, err
	}
	d := &net.Dialer{Timeout: 10 * time.Second}
	if !allowedHost(host) {
		d.Control = func(_, resolved string, _ syscall.RawConn) error {
			ap, err := netip.ParseAddrPort(resolved)
			if err != nil || !public(ap.Addr()) {
				return errPrivateAddress
			}
			return nil
		}
	}
	return d.DialContext(ctx, network, address)
}

// No proxy: through one, the address check would see the proxy instead of the target.
var fetchClient = &http.Client{
	Timeout:   20 * time.Second,
	Transport: &http.Transport{DialContext: dialPublic, ForceAttemptHTTP2: true, IdleConnTimeout: 30 * time.Second},
}

// Fetch downloads a remote image (used to cache covers locally).
func Fetch(raw string) (io.ReadCloser, error) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, fmt.Errorf("url inválida")
	}
	req, err := http.NewRequest(http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, fmt.Errorf("url inválida")
	}
	req.Header.Set("User-Agent", "calm/1.0")
	resp, err := fetchClient.Do(req)
	if err != nil {
		// the detail stays in the log: it would tell which internal hosts and ports exist
		slog.Warn("image download", "err", err)
		if errors.Is(err, errPrivateAddress) {
			return nil, errPrivateAddress
		}
		return nil, fmt.Errorf("download falhou: não foi possível acessar o endereço")
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("download falhou: HTTP %d", resp.StatusCode)
	}
	return resp.Body, nil
}
