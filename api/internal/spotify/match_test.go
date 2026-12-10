package spotify

import "testing"

func TestParseAlbumID(t *testing.T) {
	const id = "0123456789abcdefABCDEF"
	for in, ok := range map[string]bool{
		id:                    true,
		"spotify:album:" + id: true,
		"https://open.spotify.com/album/" + id + "?si=x": true,
		"https://open.spotify.com/intl-pt/album/" + id:   true,
		"https://open.spotify.com/track/" + id:           false,
		"https://example.com/album/" + id:                false,
		"abc":                                            false,
	} {
		got, gotOK := ParseAlbumID(in)
		if gotOK != ok || (ok && got != id) {
			t.Errorf("ParseAlbumID(%q) = %q, %v", in, got, gotOK)
		}
	}
}

func TestPick(t *testing.T) {
	alb := func(id, name, artist, year, typ string) Album {
		return Album{ID: id, Name: name, Artists: []string{artist}, Year: year, Type: typ}
	}
	tests := []struct {
		name    string
		title   string
		artists []string
		year    int
		found   []Album
		skip    []string
		want    string
	}{
		{"accents and article", "Canção Azul", []string{"The Fictícios"}, 0, []Album{alb("1", "Cancao azul", "Ficticios", "1970", "album")}, nil, "1"},
		{"prefers plain edition", "Blue Song", []string{"Nobody"}, 1970, []Album{alb("d", "Blue Song (Deluxe Edition)", "Nobody", "1970", "album"), alb("p", "Blue Song", "Nobody", "2001", "album")}, nil, "p"},
		{"remaster only", "Blue Song", []string{"Nobody"}, 1970, []Album{alb("r", "Blue Song - Remastered 2011", "Nobody", "2011", "album")}, nil, "r"},
		{"wrong artist", "Blue Song", []string{"Nobody"}, 0, []Album{alb("1", "Blue Song", "Someone Else", "1970", "album")}, nil, ""},
		{"wrong title", "Blue Song", []string{"Nobody"}, 0, []Album{alb("1", "Blue Songs Live", "Nobody", "1970", "album")}, nil, ""},
		{"rejected by user", "Blue Song", []string{"Nobody"}, 0, []Album{alb("1", "Blue Song", "Nobody", "1970", "album")}, []string{"1"}, ""},
		{"various needs year", "Hits", []string{"Vários"}, 0, []Album{alb("1", "Hits", "Various Artists", "1980", "compilation")}, nil, ""},
		{"various with year", "Hits", []string{"Vários"}, 1980, []Album{alb("1", "Hits", "Various Artists", "1980", "compilation")}, nil, "1"},
		{"partial artist", "Blue Song", []string{"Fulano"}, 0, []Album{alb("1", "Blue Song", "Fulano & The Band", "1970", "album")}, nil, "1"},
		{"exact artist first", "Blue Song", []string{"Fulano"}, 0, []Album{alb("p", "Blue Song", "Fulano Trio", "1970", "album"), alb("e", "Blue Song", "Os Fulano", "1970", "album")}, nil, "e"},
		{"artist is not a word prefix", "Blue Song", []string{"Ana"}, 0, []Album{alb("1", "Blue Song", "Anabela", "1970", "album")}, nil, ""},
		{"spacing", "Radio Wave", []string{"Nobody"}, 0, []Album{alb("1", "Radio-Wave", "Nobody", "1970", "album"), alb("2", "Radiowave", "Nobody", "1970", "album")}, nil, "1"},
		{"one letter", "Dias de Folia", []string{"Nobody"}, 0, []Album{alb("1", "Dia de Folia", "Nobody", "1970", "album")}, nil, "1"},
		{"other volume", "Forro Bom Vol 2", []string{"Nobody"}, 0, []Album{alb("1", "Forro Bom Vol 3", "Nobody", "1970", "album")}, nil, ""},
		{"other roman volume", "Forro Bom II", []string{"Nobody"}, 0, []Album{alb("1", "Forro Bom I", "Nobody", "1970", "album")}, nil, ""},
		{"missing volume", "Forro Bom 2", []string{"Nobody"}, 0, []Album{alb("1", "Forro Bom", "Nobody", "1970", "album")}, nil, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ""
			if a := Pick(tt.title, tt.artists, tt.year, tt.found, tt.skip); a != nil {
				got = a.ID
			}
			if got != tt.want {
				t.Errorf("got %q, want %q", got, tt.want)
			}
		})
	}
}
