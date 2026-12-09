package authorinfo

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMatchCountry(t *testing.T) {
	opts := []string{"Brasil", "EUA", "Inglaterra", "Suiça"}
	cases := []struct {
		in   []string
		want string
	}{
		{[]string{"Brasil"}, "Brasil"},
		{[]string{"Império do Brasil", "Brasil"}, "Brasil"},
		{[]string{"Estados Unidos"}, "EUA"},
		{[]string{"Reino Unido"}, "Inglaterra"},
		{[]string{"Suíça"}, "Suiça"},            // accent-insensitive, keeps CALM's spelling
		{[]string{"Japão", "Brasil"}, "Brasil"}, // first known candidate wins
		{[]string{"Japão"}, "Japão"},            // unknown: first candidate
		{nil, ""},
	}
	for _, c := range cases {
		if got := MatchCountry(c.in, opts); got != c.want {
			t.Errorf("MatchCountry(%v) = %q; want %q", c.in, got, c.want)
		}
	}
}

// fakeWikidata answers the three API calls Find makes.
func fakeWikidata(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		switch {
		case q.Get("action") == "wbsearchentities" && q.Get("search") == "Mariano Teixeira Lopes":
			w.Write([]byte(`{"search":[
				{"id":"Q2","label":"Mariano Teixeira Lopes","description":"escola"},
				{"id":"Q3","label":"Mariano Teixeira Lopes","description":"homônimo"},
				{"id":"Q1","label":"Mariano Teixeira Lopes","description":"escritor brasileiro","concepturi":"http://www.wikidata.org/entity/Q1"}]}`))
		case q.Get("action") == "wbsearchentities":
			w.Write([]byte(`{"search":[]}`))
		case q.Get("ids") == "Q2|Q3|Q1":
			w.Write([]byte(`{"entities":{
				"Q2":{"claims":{"P31":[{"mainsnak":{"datavalue":{"value":{"id":"Q3914"}}}}]}},
				"Q3":{"claims":{"P31":[{"mainsnak":{"datavalue":{"value":{"id":"Q5"}}}}]}},
				"Q1":{"claims":{
					"P31":[{"mainsnak":{"datavalue":{"value":{"id":"Q5"}}}}],
					"P106":[{"mainsnak":{"datavalue":{"value":{"id":"Q36180"}}}}],
					"P18":[{"mainsnak":{"datavalue":{"value":"Mariano 1971.tif"}}},{"mainsnak":{"datavalue":{"value":"Mariano Teixeira Lopes.jpg"}}}],
					"P27":[{"mainsnak":{"datavalue":{"value":{"id":"Q155"}}}}],
					"P19":[{"mainsnak":{"datavalue":{"value":{"id":"Q9"}}}}]}}}}`))
		case q.Get("ids") == "Q9":
			w.Write([]byte(`{"entities":{"Q9":{"claims":{"P17":[{"mainsnak":{"datavalue":{"value":{"id":"Q155"}}}}]}}}}`))
		case q.Get("ids") == "Q155":
			w.Write([]byte(`{"entities":{"Q155":{"labels":{"pt":{"value":"Brasil"}}}}}`))
		default:
			t.Errorf("unexpected request %s", r.URL)
			http.Error(w, "unexpected", 500)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestWikidataFind(t *testing.T) {
	srv := fakeWikidata(t)
	w := &Wikidata{HTTP: srv.Client(), Base: srv.URL}
	r, err := w.Find(context.Background(), "Mariano Teixeira Lopes")
	if err != nil {
		t.Fatal(err)
	}
	// the writer (Q1) beats the school (not human) and the namesake (no writer job)
	if r.Description != "escritor brasileiro" {
		t.Errorf("picked the wrong entity: %+v", r)
	}
	if !strings.HasSuffix(r.ImageURL, "/Mariano_Teixeira_Lopes.jpg?width=500") {
		t.Errorf("image should prefer the jpg: %q", r.ImageURL)
	}
	if len(r.Countries) != 1 || r.Countries[0] != "Brasil" {
		t.Errorf("countries should be deduplicated: %v", r.Countries)
	}
	if _, err := w.Find(context.Background(), "Ninguém"); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown name: got %v", err)
	}
}

func TestMusicianProfileAcceptsBands(t *testing.T) {
	band := entity{Claims: map[string][]claim{}}
	var c claim
	c.Mainsnak.Datavalue.Value = []byte(`{"id":"Q215380"}`)
	band.Claims["P31"] = []claim{c}
	if Musician.Accept(band) {
		t.Error("a group without a music id should not be accepted")
	}
	var mb claim
	mb.Mainsnak.Datavalue.Value = []byte(`"abc-123"`)
	band.Claims["P434"] = []claim{mb} // MusicBrainz artist id
	if !Musician.Accept(band) || Musician.Score(band) != 2 {
		t.Error("a band with a MusicBrainz id should be accepted and preferred")
	}
	if Writer.Accept(band) {
		t.Error("the writer profile only accepts humans")
	}
}

type stubFinder struct {
	name string
	res  *Result
	err  error
}

func (s stubFinder) Name() string { return s.name }
func (s stubFinder) Find(context.Context, string) (*Result, error) {
	if s.res == nil {
		return nil, s.err
	}
	r := *s.res
	return &r, nil
}

func TestChain(t *testing.T) {
	ctx := context.Background()
	wiki := stubFinder{name: "Wikidata", res: &Result{Name: "Banda Fictícia", Countries: []string{"Brasil"}, Source: "Wikidata"}}
	disc := stubFinder{name: "Discogs", res: &Result{ImageURL: "https://discogs/x.jpg", Source: "Discogs"}}
	r, err := Chain{wiki, disc}.Find(ctx, "Banda Fictícia")
	if err != nil || r.Countries[0] != "Brasil" || r.ImageURL != "https://discogs/x.jpg" || r.ImageSource != "Discogs" {
		t.Errorf("photo should come from the fallback, data from the first: %+v %v", r, err)
	}
	wiki.res.ImageURL = "https://commons/y.jpg"
	r, _ = Chain{wiki, disc}.Find(ctx, "x")
	if r.ImageURL != "https://commons/y.jpg" || r.ImageSource != "" {
		t.Errorf("the first photo wins: %+v", r)
	}
	none := stubFinder{name: "Wikidata", err: ErrNotFound}
	r, _ = Chain{none, disc}.Find(ctx, "x")
	if r == nil || r.Source != "Discogs" {
		t.Errorf("second source should answer when the first does not know the name: %+v", r)
	}
	if _, err := (Chain{none}).Find(ctx, "x"); !errors.Is(err, ErrNotFound) {
		t.Errorf("nobody knows: %v", err)
	}
}
