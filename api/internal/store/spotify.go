package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// Only the album id and the outcome of the last check are kept: no Spotify metadata or art.
const spotifySchema = `
CREATE TABLE IF NOT EXISTS spotify_links (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  album_id TEXT NOT NULL DEFAULT '',
  manual INTEGER NOT NULL DEFAULT 0,
  query TEXT NOT NULL DEFAULT '',
  rejected TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL
);
`

// SpotifyLink is the state of one record: an empty AlbumID means "not found".
type SpotifyLink struct {
	ItemID    string    `json:"-"`
	AlbumID   string    `json:"album_id"`
	Manual    bool      `json:"manual"`
	Query     string    `json:"-"` // title/artists searched, to notice edits
	Rejected  string    `json:"-"` // comma separated album ids the user refused
	CheckedAt time.Time `json:"checked_at"`
}

const spotifyCols = "item_id, album_id, manual, query, rejected, checked_at"

func scanSpotify(r scanner) (SpotifyLink, error) {
	var l SpotifyLink
	var at string
	err := r.Scan(&l.ItemID, &l.AlbumID, &l.Manual, &l.Query, &l.Rejected, &at)
	l.CheckedAt, _ = time.Parse(time.RFC3339Nano, at)
	return l, err
}

// SpotifyLink returns the link of an item, or nil if it was never checked.
func (s *Store) SpotifyLink(ctx context.Context, itemID string) (*SpotifyLink, error) {
	l, err := scanSpotify(s.db.QueryRowContext(ctx, "SELECT "+spotifyCols+" FROM spotify_links WHERE item_id=?", itemID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &l, nil
}

func (s *Store) SpotifyLinks(ctx context.Context) (map[string]SpotifyLink, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+spotifyCols+" FROM spotify_links")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]SpotifyLink{}
	for rows.Next() {
		l, err := scanSpotify(rows)
		if err != nil {
			return nil, err
		}
		out[l.ItemID] = l
	}
	return out, rows.Err()
}

func (s *Store) SaveSpotifyLink(ctx context.Context, l SpotifyLink) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO spotify_links(`+spotifyCols+`) VALUES(?,?,?,?,?,?)
		ON CONFLICT(item_id) DO UPDATE SET album_id=excluded.album_id, manual=excluded.manual, query=excluded.query,
		rejected=excluded.rejected, checked_at=excluded.checked_at`,
		l.ItemID, l.AlbumID, l.Manual, l.Query, l.Rejected, l.CheckedAt.UTC().Format(time.RFC3339Nano))
	return err
}
