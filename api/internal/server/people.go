package server

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"calm/api/internal/authorinfo"
	"calm/api/internal/collections"
	"calm/api/internal/store"

	"github.com/go-chi/chi/v5"
)

// People registries (book authors, vinyl artists): name, country and profile picture,
// with a lookup on the internet (authorinfo) to fill the country and the photo.

// personFinders: writers on Wikidata; musicians on Wikidata with the Discogs artist photo as fallback.
func (s *Server) personFinder(p store.People) authorinfo.Finder {
	if p == store.Artists {
		return authorinfo.Chain{authorinfo.NewWikidata(authorinfo.Musician), discogsArtists{s}}
	}
	return authorinfo.NewWikidata(authorinfo.Writer)
}

// discogsArtists adapts the Discogs client (token read at call time) to authorinfo.Finder, photo only.
type discogsArtists struct{ s *Server }

func (d discogsArtists) Name() string { return "Discogs" }

func (d discogsArtists) Find(ctx context.Context, name string) (*authorinfo.Result, error) {
	cl, err := d.s.discogsClient(ctx)
	if err != nil {
		return nil, authorinfo.ErrNotFound // no token: just skip this source
	}
	img, err := cl.ArtistImage(ctx, name)
	if err != nil || img == "" {
		return nil, authorinfo.ErrNotFound
	}
	return &authorinfo.Result{Name: name, ImageURL: img, Source: d.Name()}, nil
}

// peopleOf returns the registry that feeds a collection field, if any.
func peopleOf(c *collections.Collection, field string) (store.People, bool) {
	for _, p := range []store.People{store.Authors, store.Artists} {
		if p.Collection == c.Key && p.Field == field {
			return p, true
		}
	}
	return store.People{}, false
}

// routePeople mounts /registry/{authors|artists}/... (call inside the /registry route).
func (s *Server) routePeople(r chi.Router) {
	for _, p := range []store.People{store.Authors, store.Artists} {
		p := p
		r.Get("/"+p.Table, s.listPeople(p))
		r.Post("/"+p.Table, s.savePerson(p))
		r.Get("/"+p.Table+"/lookup", s.lookupPerson(p))
		r.Put("/"+p.Table+"/{id}", s.savePerson(p))
		r.Delete("/"+p.Table+"/{id}", s.deletePerson(p))
		r.Post("/"+p.Table+"/{id}/lookup", s.fetchPerson(p))
		r.Put("/"+p.Table+"/{id}/image", s.uploadImage(p.Table))
	}
}

func (s *Server) listPeople(p store.People) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// items are the source of truth: names already used show up here (no-op for known names)
		if err := s.st.SeedPeople(r.Context(), p); err != nil {
			fail(w, 500, err)
			return
		}
		out, err := s.st.ListPeople(r.Context(), p)
		if err != nil {
			fail(w, 500, err)
			return
		}
		writeJSON(w, 200, out)
	}
}

type personBody struct {
	store.Person
	ImageURL string `json:"image_url"` // picture found by the lookup, downloaded on save
	Lookup   bool   `json:"lookup"`    // search the internet in the background after creating
}

func (s *Server) savePerson(p store.People) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var x personBody
		if !decodeBody(w, r, &x) {
			return
		}
		x.Name, x.Country = strings.TrimSpace(x.Name), strings.TrimSpace(x.Country)
		if x.Name == "" {
			fail(w, 422, errors.New("o nome é obrigatório"))
			return
		}
		ctx := r.Context()
		id := chi.URLParam(r, "id")
		code := 200
		if id != "" {
			old, err := s.st.UpdatePerson(ctx, p, id, x.Person)
			if err != nil {
				registryErr(w, err)
				return
			}
			if old != x.Name {
				s.renamePerson(ctx, p, old, x.Name)
			}
		} else {
			res, err := s.st.CreatePerson(ctx, p, x.Person)
			if err != nil {
				registryErr(w, err)
				return
			}
			id, code = res.ID, 201
		}
		if x.ImageURL != "" {
			if _, err := s.storeRemoteImage(ctx, p.Table, id, x.ImageURL); err != nil {
				fail(w, 502, errors.New("cadastro salvo, mas a foto não pôde ser baixada: "+err.Error()))
				return
			}
		} else if x.Lookup {
			go func() { // best effort, the form does not wait for the internet
				if _, err := s.applyLookup(context.Background(), p, id); err != nil {
					slog.Info("person lookup", "table", p.Table, "name", x.Name, "err", err)
				}
			}()
		}
		out, err := s.st.PersonByID(ctx, p, id)
		if err != nil {
			registryErr(w, err)
			return
		}
		writeJSON(w, code, out)
	}
}

// renamePerson replaces the old name in the names list of every item.
func (s *Server) renamePerson(ctx context.Context, p store.People, oldName, newName string) {
	c := collections.Get(p.Collection)
	items, _ := s.st.All(ctx, c)
	for _, it := range items {
		var list []any
		switch v := it.Data[p.Field].(type) {
		case []any:
			list = v
		case []string:
			for _, x := range v {
				list = append(list, x)
			}
		}
		changed := false
		for i, a := range list {
			if n, _ := a.(string); strings.EqualFold(n, oldName) {
				list[i], changed = newName, true
			}
		}
		if changed {
			it.Data[p.Field] = list
			_, _ = s.st.Update(ctx, c, it.ID, it.Data)
		}
	}
}

func (s *Server) deletePerson(p store.People) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")
		old, _ := s.st.PersonByID(r.Context(), p, id)
		if err := s.st.DeletePerson(r.Context(), p, id); err != nil {
			registryErr(w, err)
			return
		}
		if old != nil {
			s.media.Remove(old.Image)
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

type personFound struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Country     string `json:"country,omitempty"`
	ImageURL    string `json:"image_url,omitempty"`
	ImageSource string `json:"image_source,omitempty"`
	SourceURL   string `json:"source_url,omitempty"`
	Source      string `json:"source"`
}

// findPerson asks the internet and spells the country the way the collection does.
func (s *Server) findPerson(ctx context.Context, p store.People, name string) (*personFound, error) {
	res, err := s.personFinder(p).Find(ctx, strings.TrimSpace(name))
	if err != nil {
		return nil, err
	}
	var opts []string
	if f := s.options(collections.Get(p.Collection), ctx).Field("country"); f != nil {
		opts = f.Options
	}
	return &personFound{Name: res.Name, Description: res.Description, Country: authorinfo.MatchCountry(res.Countries, opts),
		ImageURL: res.ImageURL, ImageSource: res.ImageSource, SourceURL: res.SourceURL, Source: res.Source}, nil
}

func lookupErr(w http.ResponseWriter, err error) {
	if errors.Is(err, authorinfo.ErrNotFound) {
		fail(w, 404, err)
		return
	}
	fail(w, 502, err)
}

// lookupPerson searches by name without saving anything (used while filling the form).
func (s *Server) lookupPerson(p store.People) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := r.URL.Query().Get("name")
		if strings.TrimSpace(name) == "" {
			fail(w, 422, errors.New("informe o nome"))
			return
		}
		found, err := s.findPerson(r.Context(), p, name)
		if err != nil {
			lookupErr(w, err)
			return
		}
		writeJSON(w, 200, found)
	}
}

// applyLookup searches a registered person and applies the result: the photo is
// always replaced (like the label camera button); the country only fills a blank one.
func (s *Server) applyLookup(ctx context.Context, p store.People, id string) (*personFound, error) {
	x, err := s.st.PersonByID(ctx, p, id)
	if err != nil {
		return nil, err
	}
	found, err := s.findPerson(ctx, p, x.Name)
	if err != nil {
		return nil, err
	}
	if x.Country == "" && found.Country != "" {
		x.Country = found.Country
		if _, err := s.st.UpdatePerson(ctx, p, id, *x); err != nil {
			return nil, err
		}
	}
	if found.ImageURL != "" {
		if _, err := s.storeRemoteImage(ctx, p.Table, id, found.ImageURL); err != nil {
			return nil, err
		}
	}
	return found, nil
}

func (s *Server) fetchPerson(p store.People) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		found, err := s.applyLookup(r.Context(), p, chi.URLParam(r, "id"))
		switch {
		case errors.Is(err, store.ErrNotFound):
			registryErr(w, err)
		case err != nil:
			lookupErr(w, err)
		default:
			out, _ := s.st.PersonByID(r.Context(), p, chi.URLParam(r, "id"))
			writeJSON(w, 200, map[string]any{"person": out, "found": found})
		}
	}
}
