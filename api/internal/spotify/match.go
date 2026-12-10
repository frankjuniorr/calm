package spotify

import (
	"context"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

var (
	// "(Deluxe Edition)", "[2011 Remaster]", " - Remastered 2009": edition notes, not part of the album name
	bracketed = regexp.MustCompile(`\s*[\(\[][^\)\]]*[\)\]]`)
	dashed    = regexp.MustCompile(`(?i)\s+-\s+[^-]*(remaster|deluxe|edition|edi[cç][aã]o|version|vers[aã]o|anniversary|mono|stereo|reissue)[^-]*$`)
	albumID   = regexp.MustCompile(`^(?:https?://open\.spotify\.com/(?:intl-[a-z]+(?:-[a-z]+)?/)?(?:embed/)?album/|spotify:album:)?([0-9A-Za-z]{22})(?:[/?#].*)?$`)
)

// ParseAlbumID accepts an album link, URI or bare id.
func ParseAlbumID(s string) (string, bool) {
	m := albumID.FindStringSubmatch(strings.TrimSpace(s))
	if m == nil {
		return "", false
	}
	return m[1], true
}

// key folds case, accents and punctuation so that names can be compared.
func key(s string) string {
	s = strings.ReplaceAll(s, "&", " and ")
	// NFD splits accents into combining marks, dropped below
	var b strings.Builder
	for _, r := range norm.NFD.String(s) {
		if !unicode.Is(unicode.Mn, r) {
			b.WriteRune(unicode.ToLower(r))
		}
	}
	words := strings.FieldsFunc(b.String(), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
	if len(words) > 1 && words[0] == "the" {
		words = words[1:]
	}
	return strings.Join(words, " ")
}

func baseTitle(s string) string {
	t := dashed.ReplaceAllString(bracketed.ReplaceAllString(s, ""), "")
	if strings.TrimSpace(t) == "" {
		return s
	}
	return t
}

func various(artists []string) bool {
	for _, a := range artists {
		switch key(a) {
		case "various", "various artists", "varios", "varios artistas", "va":
			return true
		}
	}
	return false
}

// artistName drops the Portuguese article too ("Os Fulanos" = "Fulanos").
func artistName(s string) string {
	words := strings.Fields(key(s))
	if len(words) > 1 && (words[0] == "os" || words[0] == "as") {
		words = words[1:]
	}
	return strings.Join(words, " ")
}

// artistScore is 2 for the same name, 1 when one name contains the other as whole words
// ("Fulano" and "Fulano & The Band") and 0 otherwise.
func artistScore(want, got []string) int {
	score := 0
	for _, w := range want {
		for _, g := range got {
			a, b := artistName(w), artistName(g)
			switch {
			case a == "" || b == "":
			case a == b:
				return 2
			case strings.Contains(" "+a+" ", " "+b+" "), strings.Contains(" "+b+" ", " "+a+" "):
				score = 1
			}
		}
	}
	return score
}

var numeral = regexp.MustCompile(`^([0-9]+|[ivx]+)$`)

func numerals(s string) (out []string) {
	for _, w := range strings.Fields(s) {
		if numeral.MatchString(w) {
			out = append(out, w)
		}
	}
	return out
}

// sameTitle tolerates spacing and, in long titles, one different letter, but never
// a different number: volumes must not be confused.
func sameTitle(a, b string) bool {
	x, y := strings.ReplaceAll(a, " ", ""), strings.ReplaceAll(b, " ", "")
	if x == y {
		return x != ""
	}
	return len(x) >= 8 && slices.Equal(numerals(a), numerals(b)) && oneEdit([]rune(x), []rune(y))
}

// oneEdit reports whether one insertion, removal or substitution turns a into b.
func oneEdit(a, b []rune) bool {
	if len(a) > len(b) {
		a, b = b, a
	}
	if len(b)-len(a) > 1 {
		return false
	}
	i := 0
	for i < len(a) && a[i] == b[i] {
		i++
	}
	if len(a) == len(b) {
		return i == len(a) || slices.Equal(a[i+1:], b[i+1:])
	}
	return slices.Equal(a[i:], b[i+1:])
}

// Pick chooses the album that is safely the record, or nil when in doubt (the user
// then chooses among the candidates). year is the original release year, 0 if unknown.
func Pick(title string, artists []string, year int, found []Album, skip []string) *Album {
	full, base := key(title), key(baseTitle(title))
	var best *Album
	bestScore := 0
	for i := range found {
		a := &found[i]
		name := key(baseTitle(a.Name))
		if slices.Contains(skip, a.ID) || !sameTitle(base, name) {
			continue
		}
		y, _ := strconv.Atoi(a.Year)
		score := 1000
		if various(artists) {
			// compilations have no artist to compare: require the year too
			if !various(a.Artists) || year == 0 || y != year {
				continue
			}
		} else {
			artist := artistScore(artists, a.Artists)
			if artist == 0 {
				continue
			}
			score += artist * 1000
		}
		// an exact title beats a tolerated one
		if name == base {
			score += 500
		}
		if key(a.Name) == full {
			score += 400
		} else if key(a.Name) == base {
			score += 300
		}
		if a.Type == "album" {
			score += 200
		}
		if year > 0 && y > 0 {
			score -= min(abs(y-year), 99)
		}
		if score > bestScore {
			best, bestScore = a, score
		}
	}
	return best
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

func quoteless(s string) string {
	return strings.Join(strings.Fields(strings.ReplaceAll(s, `"`, " ")), " ")
}

// Candidates searches with field filters first and falls back to plain words.
func (c *Client) Candidates(ctx context.Context, title string, artists []string) ([]Album, error) {
	t, a := quoteless(baseTitle(title)), ""
	if len(artists) > 0 && !various(artists) {
		a = quoteless(artists[0])
	}
	q := "album:" + t
	if a != "" {
		q += " artist:" + a
	}
	found, err := c.Search(ctx, q)
	if err != nil {
		return nil, err
	}
	if Pick(title, artists, 0, found, nil) != nil {
		return found, nil
	}
	more, err := c.Search(ctx, strings.TrimSpace(t+" "+a))
	if err != nil {
		return nil, err
	}
	for _, m := range more {
		if !slices.ContainsFunc(found, func(x Album) bool { return x.ID == m.ID }) {
			found = append(found, m)
		}
	}
	return found, nil
}
