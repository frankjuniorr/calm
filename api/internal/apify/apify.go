// Package apify fetches Instagram profile pictures through the Apify instagram-profile-scraper actor.
package apify

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var ErrNoToken = errors.New("token do Apify não configurado (Configurações → Integrações)")

type Client struct {
	Token string
	HTTP  *http.Client
}

func New(token string) *Client {
	return &Client{Token: token, HTTP: &http.Client{Timeout: 150 * time.Second}}
}

var userRe = regexp.MustCompile(`^[A-Za-z0-9._]{1,30}$`)

// Username extracts the handle from "@user", "user" or an instagram.com URL.
func Username(v string) (string, error) {
	v = strings.TrimSpace(v)
	if strings.Contains(v, "instagram.com") {
		if !strings.HasPrefix(v, "http") {
			v = "https://" + v
		}
		u, err := url.Parse(v)
		if err != nil {
			return "", errors.New("link do Instagram inválido")
		}
		v = strings.Trim(strings.SplitN(strings.TrimPrefix(u.Path, "/"), "/", 2)[0], "/")
	}
	v = strings.TrimPrefix(v, "@")
	if !userRe.MatchString(v) {
		return "", errors.New("usuário do Instagram inválido")
	}
	return v, nil
}

// ProfilePicture returns the URL of the profile picture (short-lived: download it right away).
func (c *Client) ProfilePicture(ctx context.Context, user string) (string, error) {
	if c.Token == "" {
		return "", ErrNoToken
	}
	body, _ := json.Marshal(map[string]any{"usernames": []string{user}})
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost,
		"https://api.apify.com/v2/acts/apify~instagram-profile-scraper/run-sync-get-dataset-items", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	switch {
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		return "", errors.New("token do Apify inválido")
	case resp.StatusCode >= 300:
		return "", fmt.Errorf("Apify respondeu HTTP %d", resp.StatusCode)
	}
	var items []struct {
		HD  string `json:"profilePicUrlHD"`
		Pic string `json:"profilePicUrl"`
	}
	if err := json.Unmarshal(raw, &items); err != nil || len(items) == 0 {
		return "", errors.New("perfil não encontrado no Instagram")
	}
	if items[0].HD != "" {
		return items[0].HD, nil
	}
	if items[0].Pic != "" {
		return items[0].Pic, nil
	}
	return "", errors.New("perfil sem foto")
}
