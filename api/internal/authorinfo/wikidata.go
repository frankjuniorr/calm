package authorinfo

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Wikidata searches wikidata.org. No API key needed.
type Wikidata struct {
	HTTP    *http.Client
	Base    string // default https://www.wikidata.org
	Profile Profile
}

// Profile says which entities can be the person searched and where their country is.
type Profile struct {
	Accept       func(e entity) bool // can this entity be the one?
	Score        func(e entity) int  // higher = more likely among namesakes
	CountryProps []string            // properties holding a country (citizenship, country of origin)
	PlaceProps   []string            // properties holding a place whose country (P17) also counts
}

// Writer: a human, preferably with a writing occupation.
var Writer = Profile{
	Accept:       func(e entity) bool { return e.has("P31", "Q5") },
	Score:        func(e entity) int { return e.anyOf("P106", writerJobs) * 2 },
	CountryProps: []string{"P27"},
	PlaceProps:   []string{"P19"},
}

// Musician: a human or a group. Bands are not humans on Wikidata, so a MusicBrainz
// or Discogs artist id (P434/P1953) is what tells a musical artist apart.
var Musician = Profile{
	Accept: func(e entity) bool { return e.has("P31", "Q5") || musical(e) },
	Score: func(e entity) int {
		if musical(e) || e.anyOf("P106", musicJobs) > 0 {
			return 2
		}
		return 0
	},
	CountryProps: []string{"P27", "P495"}, // citizenship, country of origin (bands)
	PlaceProps:   []string{"P19", "P740"}, // birthplace, location of formation
}

func musical(e entity) bool { return len(e.Claims["P434"]) > 0 || len(e.Claims["P1953"]) > 0 }

var musicJobs = map[string]bool{
	"Q639669": true, "Q177220": true, "Q36834": true, "Q488205": true, "Q753110": true, // musician, singer, composer, singer-songwriter, songwriter
	"Q855091": true, "Q130857": true, "Q183945": true, "Q386854": true, "Q2252262": true, // guitarist, DJ, record producer, drummer, rapper
	"Q486748": true, "Q806349": true, // pianist, bandleader
}

func NewWikidata(p Profile) *Wikidata {
	return &Wikidata{HTTP: &http.Client{Timeout: 15 * time.Second}, Profile: p}
}

func contains(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}

func (w *Wikidata) Name() string { return "Wikidata" }

// Occupations that make a namesake more likely to be the book's author.
var writerJobs = map[string]bool{
	"Q36180": true, "Q482980": true, "Q6625963": true, "Q49757": true, "Q1930187": true, // writer, author, novelist, poet, journalist
	"Q201788": true, "Q4964182": true, "Q11774202": true, "Q333634": true, "Q214917": true, // historian, philosopher, essayist, translator, playwright
	"Q715301": true, "Q1114448": true, "Q28389": true, "Q4853732": true, "Q1607826": true, // comics artist, cartoonist, screenwriter, children's writer, editor
	"Q18814623": true, "Q15949613": true, // autobiographer, short story writer
}

type claim struct {
	Mainsnak struct {
		Datavalue struct {
			Value json.RawMessage `json:"value"`
		} `json:"datavalue"`
	} `json:"mainsnak"`
}

type entity struct {
	Claims map[string][]claim `json:"claims"`
	Labels map[string]struct {
		Value string `json:"value"`
	} `json:"labels"`
}

func (e entity) has(prop, id string) bool { return contains(e.ids(prop), id) }

// anyOf returns 1 when some value of prop is in set.
func (e entity) anyOf(prop string, set map[string]bool) int {
	for _, v := range e.ids(prop) {
		if set[v] {
			return 1
		}
	}
	return 0
}

// ids returns the entity ids of an item-valued property, in order.
func (e entity) ids(prop string) []string {
	var out []string
	for _, c := range e.Claims[prop] {
		var v struct {
			ID string `json:"id"`
		}
		if json.Unmarshal(c.Mainsnak.Datavalue.Value, &v) == nil && v.ID != "" {
			out = append(out, v.ID)
		}
	}
	return out
}

// image returns the first Commons file of P18, preferring web formats over TIFF.
func (e entity) image() string {
	var files []string
	for _, c := range e.Claims["P18"] {
		var f string
		if json.Unmarshal(c.Mainsnak.Datavalue.Value, &f) == nil && f != "" {
			files = append(files, f)
		}
	}
	for _, f := range files {
		l := strings.ToLower(f)
		if strings.HasSuffix(l, ".jpg") || strings.HasSuffix(l, ".jpeg") || strings.HasSuffix(l, ".png") {
			return f
		}
	}
	if len(files) > 0 {
		return files[0]
	}
	return ""
}

func (e entity) label() string {
	for _, l := range []string{"pt", "pt-br", "en"} {
		if v, ok := e.Labels[l]; ok {
			return v.Value
		}
	}
	return ""
}

func (w *Wikidata) api(ctx context.Context, q url.Values, out any) error {
	base := w.Base
	if base == "" {
		base = "https://www.wikidata.org"
	}
	q.Set("format", "json")
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, base+"/w/api.php?"+q.Encode(), nil)
	req.Header.Set("User-Agent", "CALM/1.0 (personal collection manager)")
	resp, err := w.HTTP.Do(req)
	if err != nil {
		return fmt.Errorf("Wikidata: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("Wikidata: HTTP %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(out)
}

func (w *Wikidata) entities(ctx context.Context, ids []string, props string) (map[string]entity, error) {
	var r struct {
		Entities map[string]entity `json:"entities"`
	}
	if len(ids) == 0 {
		return map[string]entity{}, nil
	}
	err := w.api(ctx, url.Values{"action": {"wbgetentities"}, "ids": {strings.Join(ids, "|")}, "props": {props}, "languages": {"pt|pt-br|en"}}, &r)
	return r.Entities, err
}

func (w *Wikidata) Find(ctx context.Context, name string) (*Result, error) {
	var s struct {
		Search []struct {
			ID          string `json:"id"`
			Label       string `json:"label"`
			Description string `json:"description"`
			URL         string `json:"concepturi"`
		} `json:"search"`
	}
	if err := w.api(ctx, url.Values{"action": {"wbsearchentities"}, "search": {name}, "language": {"pt"}, "uselang": {"pt"}, "type": {"item"}, "limit": {"10"}}, &s); err != nil {
		return nil, err
	}
	if len(s.Search) == 0 {
		return nil, ErrNotFound
	}
	ids := make([]string, len(s.Search))
	for i, x := range s.Search {
		ids[i] = x.ID
	}
	ents, err := w.entities(ctx, ids, "claims")
	if err != nil {
		return nil, err
	}

	// best match for the profile: its score first, then having a photo, then search rank
	p := w.Profile
	if p.Accept == nil {
		p = Writer
	}
	best, bestScore := -1, -1
	for i, x := range s.Search {
		e := ents[x.ID]
		if !p.Accept(e) {
			continue
		}
		score := p.Score(e)
		if e.image() != "" {
			score++
		}
		if score > bestScore {
			best, bestScore = i, score
		}
	}
	if best < 0 {
		return nil, ErrNotFound
	}
	hit := s.Search[best]
	person := ents[hit.ID]
	res := &Result{Name: hit.Label, Description: hit.Description, SourceURL: hit.URL, Source: w.Name()}
	if f := person.image(); f != "" {
		res.ImageURL = "https://commons.wikimedia.org/wiki/Special:FilePath/" + url.PathEscape(strings.ReplaceAll(f, " ", "_")) + "?width=500"
	}

	// countries: the profile's country properties first, then the country of the first place found
	var countryIDs []string
	for _, prop := range p.CountryProps {
		countryIDs = append(countryIDs, person.ids(prop)...)
	}
	for _, prop := range p.PlaceProps {
		if places := person.ids(prop); len(places) > 0 {
			if ents, err := w.entities(ctx, places[:1], "claims"); err == nil {
				countryIDs = append(countryIDs, ents[places[0]].ids("P17")...)
			}
			break
		}
	}
	var uniq []string
	for _, id := range countryIDs {
		if !contains(uniq, id) {
			uniq = append(uniq, id)
		}
	}
	if len(uniq) > 0 {
		if labels, err := w.entities(ctx, uniq, "labels"); err == nil {
			for _, id := range uniq {
				if l := labels[id].label(); l != "" && !contains(res.Countries, l) {
					res.Countries = append(res.Countries, l)
				}
			}
		}
	}
	return res, nil
}
