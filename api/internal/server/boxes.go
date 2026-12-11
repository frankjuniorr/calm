package server

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"sort"
	"strconv"
	"strings"

	"calm/api/internal/collections"
	"calm/api/internal/media"
	"calm/api/internal/store"

	"github.com/go-chi/chi/v5"
)

type boxJSON struct {
	store.Box
	Spine string `json:"spine,omitempty"`
	Front string `json:"front,omitempty"`
	Back  string `json:"back,omitempty"`
}

func presentBox(b store.Box) boxJSON {
	url := func(p string) string {
		if p == "" {
			return ""
		}
		return "/media/" + p + "?v=" + strconv.FormatInt(b.UpdatedAt.Unix(), 10)
	}
	return boxJSON{Box: b, Spine: url(b.SpinePath), Front: url(b.FrontPath), Back: url(b.BackPath)}
}

func (s *Server) routeBoxes(r chi.Router) {
	r.Get("/boxes", s.listBoxes)
	r.Post("/boxes", s.saveBox)
	r.Put("/boxes/{id}", s.saveBox)
	r.Delete("/boxes/{id}", s.deleteBox)
	r.Put("/boxes/{id}/books", s.setBoxBooks)
	r.Put("/boxes/{id}/images/{side}", s.setBoxImage)
	r.Delete("/boxes/{id}/images/{side}", s.deleteBoxImage)
}

// ensureBox registers a box name used by a book and returns the registered spelling.
func (s *Server) ensureBox(ctx context.Context, name string) string {
	if b, err := s.st.BoxByName(ctx, name); err == nil {
		return b.Name
	}
	if _, err := s.st.CreateBox(ctx, store.Box{Name: name}); err != nil {
		slog.Warn("register box", "name", name, "err", err)
	}
	return name
}

// seedBoxes registers the boxes the books already mention (e.g. after an import).
func (s *Server) seedBoxes(ctx context.Context) {
	for _, it := range s.allBooks(ctx) {
		if name := boxOf(it); name != "" {
			s.ensureBox(ctx, name)
		}
	}
}

func (s *Server) listBoxes(w http.ResponseWriter, r *http.Request) {
	s.seedBoxes(r.Context())
	boxes, err := s.st.ListBoxes(r.Context())
	if err != nil {
		fail(w, 500, err)
		return
	}
	out := make([]boxJSON, len(boxes))
	for i, b := range boxes {
		out[i] = presentBox(b)
	}
	writeJSON(w, 200, out)
}

func (s *Server) saveBox(w http.ResponseWriter, r *http.Request) {
	var in store.Box
	if !decodeBody(w, r, &in) {
		return
	}
	if in.Name = strings.TrimSpace(in.Name); in.Name == "" {
		fail(w, 422, errors.New("o nome do box é obrigatório"))
		return
	}
	if !slices.Contains([]string{"", "box", "colecao", "estojo"}, in.Kind) {
		fail(w, 422, errors.New("tipo de box inválido"))
		return
	}
	ctx := r.Context()
	id := chi.URLParam(r, "id")
	if id == "" {
		b, err := s.st.CreateBox(ctx, in)
		if err != nil {
			registryErr(w, err)
			return
		}
		writeJSON(w, 201, presentBox(*b))
		return
	}
	old, err := s.st.Box(ctx, id)
	if err != nil {
		registryErr(w, err)
		return
	}
	b, err := s.st.UpdateBox(ctx, id, in)
	if err != nil {
		registryErr(w, err)
		return
	}
	if old.Name != b.Name {
		for _, it := range s.booksIn(ctx, old.Name) {
			it.Data["box"] = b.Name
			if err := s.saveBook(ctx, it); err != nil {
				fail(w, 500, err)
				return
			}
		}
	}
	writeJSON(w, 200, presentBox(*b))
}

// deleteBox removes the box. Its books stay in the archive unless ?books=delete.
func (s *Server) deleteBox(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	b, err := s.st.Box(ctx, chi.URLParam(r, "id"))
	if err != nil {
		registryErr(w, err)
		return
	}
	for _, it := range s.booksIn(ctx, b.Name) {
		if r.URL.Query().Get("books") == "delete" {
			err = s.removeItem(ctx, "book", it.ID)
		} else {
			delete(it.Data, "box")
			delete(it.Data, "box_position")
			err = s.saveBook(ctx, it)
		}
		if err != nil {
			fail(w, 500, err)
			return
		}
	}
	if err := s.st.DeleteBox(ctx, b.ID); err != nil {
		fail(w, 500, err)
		return
	}
	for _, p := range []string{b.SpinePath, b.FrontPath, b.BackPath} {
		s.media.Remove(p)
	}
	w.WriteHeader(http.StatusNoContent)
}

// setBoxBooks makes the box hold exactly the given books, in that order. A book that was in
// another box leaves it.
func (s *Server) setBoxBooks(w http.ResponseWriter, r *http.Request) {
	var in struct {
		IDs []string `json:"ids"`
	}
	if !decodeBody(w, r, &in) {
		return
	}
	ctx := r.Context()
	b, err := s.st.Box(ctx, chi.URLParam(r, "id"))
	if err != nil {
		registryErr(w, err)
		return
	}
	books := map[string]*store.Item{}
	for _, it := range s.allBooks(ctx) {
		books[it.ID] = it
	}
	for _, id := range in.IDs {
		if books[id] == nil {
			fail(w, 422, errors.New("livro não encontrado"))
			return
		}
	}
	left := map[string]bool{}
	for i, id := range in.IDs {
		it := books[id]
		if prev := boxOf(it); prev != "" && !strings.EqualFold(prev, b.Name) {
			left[prev] = true
		}
		it.Data["box"], it.Data["box_position"] = b.Name, float64(i+1)
		if err := s.saveBook(ctx, it); err != nil {
			fail(w, 500, err)
			return
		}
	}
	for id, it := range books {
		if strings.EqualFold(boxOf(it), b.Name) && !slices.Contains(in.IDs, id) {
			delete(it.Data, "box")
			delete(it.Data, "box_position")
			if err := s.saveBook(ctx, it); err != nil {
				fail(w, 500, err)
				return
			}
		}
	}
	for name := range left {
		s.arrangeBox(ctx, name, "", 0)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) setBoxImage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	side := chi.URLParam(r, "side")
	b, err := s.st.Box(ctx, chi.URLParam(r, "id"))
	if _, ok := store.BoxSides[side]; !ok {
		err = store.ErrNotFound
	}
	if err != nil {
		registryErr(w, err)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, media.MaxBytes+1<<20)
	file, _, err := r.FormFile("file")
	if err != nil {
		fail(w, 400, errors.New("envie o arquivo no campo multipart 'file'"))
		return
	}
	defer file.Close()
	// the id keeps two boxes whose names slug alike apart
	path, err := s.media.SaveAs("box_"+media.Slug(b.Name)+"_"+side+"_"+strings.ToLower(b.ID[len(b.ID)-6:]), file)
	if err != nil {
		fail(w, 422, err)
		return
	}
	old := map[string]string{"spine": b.SpinePath, "front": b.FrontPath, "back": b.BackPath}[side]
	if err := s.st.SetBoxImage(ctx, b.ID, side, path); err != nil {
		fail(w, 500, err)
		return
	}
	s.media.Replaced(old, path)
	saved, err := s.st.Box(ctx, b.ID)
	if err != nil {
		registryErr(w, err)
		return
	}
	writeJSON(w, 200, presentBox(*saved))
}

func (s *Server) deleteBoxImage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	side := chi.URLParam(r, "side")
	b, err := s.st.Box(ctx, chi.URLParam(r, "id"))
	if _, ok := store.BoxSides[side]; !ok {
		err = store.ErrNotFound
	}
	if err != nil {
		registryErr(w, err)
		return
	}
	if err := s.st.SetBoxImage(ctx, b.ID, side, ""); err != nil {
		fail(w, 500, err)
		return
	}
	s.media.Remove(map[string]string{"spine": b.SpinePath, "front": b.FrontPath, "back": b.BackPath}[side])
	w.WriteHeader(http.StatusNoContent)
}

// ---- books of a box ----

func (s *Server) allBooks(ctx context.Context) []*store.Item {
	items, err := s.st.All(ctx, collections.Get("book"))
	if err != nil {
		slog.Warn("list books", "err", err)
	}
	return items
}

func boxOf(it *store.Item) string {
	name, _ := it.Data["box"].(string)
	return name
}

func boxPosition(it *store.Item) float64 {
	p, _ := it.Data["box_position"].(float64)
	return p
}

// booksIn lists the books of a box in box order (books without a position go last).
func (s *Server) booksIn(ctx context.Context, name string) []*store.Item {
	var out []*store.Item
	for _, it := range s.allBooks(ctx) {
		if strings.EqualFold(boxOf(it), name) {
			out = append(out, it)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		a, b := boxPosition(out[i]), boxPosition(out[j])
		if (a == 0) != (b == 0) {
			return b == 0
		}
		return a < b
	})
	return out
}

func (s *Server) saveBook(ctx context.Context, it *store.Item) error {
	_, err := s.st.Update(ctx, collections.Get("book"), it.ID, it.Data)
	return err
}

// arrangeBox renumbers a box 1, 2, 3… putting the moved book (if any) at the wanted position;
// position 0 means "at the end" for a book that has none.
func (s *Server) arrangeBox(ctx context.Context, name, moved string, position int) {
	books := s.booksIn(ctx, name)
	if i := slices.IndexFunc(books, func(it *store.Item) bool { return it.ID == moved }); i >= 0 && position > 0 {
		it := books[i]
		books = slices.Delete(books, i, i+1)
		books = slices.Insert(books, min(position-1, len(books)), it)
	}
	for i, it := range books {
		if boxPosition(it) != float64(i+1) {
			it.Data["box_position"] = float64(i + 1)
			if err := s.saveBook(ctx, it); err != nil {
				slog.Warn("arrange box", "box", name, "id", it.ID, "err", err)
			}
		}
	}
}

// prepareBook applies the book rules before saving: a finished book is no longer being read, and
// the box name takes its registered spelling.
func (s *Server) prepareBook(ctx context.Context, data map[string]any) {
	if data["read"] == true {
		delete(data, "reading")
	}
	if name, _ := data["box"].(string); name != "" {
		data["box"] = s.ensureBox(ctx, name)
	} else {
		delete(data, "box_position")
	}
}
