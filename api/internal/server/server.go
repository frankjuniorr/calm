// Package server exposes the REST API.
package server

import (
	"bytes"
	"calm/api/internal/apify"
	"calm/api/internal/bookinfo"
	"calm/api/internal/discogs"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"calm/api/internal/collections"
	"calm/api/internal/media"
	"calm/api/internal/spotify"
	"calm/api/internal/store"
	"calm/api/internal/transfer"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

type Server struct {
	st    *store.Store
	media media.ImageStore
	books *bookinfo.Resolver

	idMu    sync.Mutex
	idCache map[string]string // discogs token -> username

	wantMu    sync.Mutex
	wantAt    time.Time
	wantItems []discogs.Want
	wantGone  map[int]time.Time // removed ids: Discogs keeps listing them for a while

	spot spotifyState
}

type ctxKey struct{}

// Version is the release of the running binary, shown on the About page.
var Version = "dev"

func New(st *store.Store, m media.ImageStore) http.Handler {
	s := &Server{st: st, media: m, books: bookinfo.NewResolver(), idCache: map[string]string{}, wantGone: map[int]time.Time{}}
	s.spot.newClient = spotify.New
	ctx := context.Background()
	s.restoreSpotifyBlock(ctx)
	if err := st.SeedRegistries(ctx); err != nil {
		slog.Error("seed registries", "err", err)
	}
	s.seedOptions(ctx)
	for _, p := range []store.People{store.Authors, store.Artists} {
		if err := s.st.SeedPeople(ctx, p); err != nil {
			slog.Error("seed people", "table", p.Table, "err", err)
		}
	}
	s.backfill(ctx)
	go func() { s.cacheAllImages(); s.backfillTracklists() }()
	r := chi.NewRouter()
	r.Use(middleware.Recoverer, middleware.Compress(5))
	r.Use(logger)

	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := st.Ping(r.Context()); err != nil {
			fail(w, http.StatusServiceUnavailable, err)
			return
		}
		writeJSON(w, 200, map[string]string{"status": "ok"})
	})

	r.Handle("/media/*", http.StripPrefix("/media/", cacheForever(m.Handler())))

	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/collections", s.listCollections)
		r.Get("/version", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]string{"version": Version}) })
		r.Get("/stats/overview", s.overview)
		r.Get("/settings/discogs", s.discogsStatus)
		r.Put("/settings/discogs", s.discogsSave)
		r.Delete("/settings/discogs", s.discogsRemove)
		r.Get("/discogs/wants", s.discogsWants)
		r.Delete("/discogs/wants/{id}", s.discogsWantDelete)
		s.routeSpotify(r)
		r.Get("/settings/apify", s.apifyStatus)
		r.Put("/settings/apify", s.apifySave)
		r.Delete("/settings/apify", s.apifyRemove)
		r.Post("/registry/stores/{id}/image", s.storeImage)
		r.Post("/registry/labels/{id}/image", s.labelImage)
		r.Put("/registry/stores/{id}/image", s.uploadImage("stores"))
		r.Put("/registry/labels/{id}/image", s.uploadImage("labels"))
		r.Get("/registry/export", s.exportLists)
		r.Post("/registry/import", s.importLists)
		r.Get("/discogs/search", s.discogsSearch)
		r.Get("/isbn/{isbn}", s.isbnLookup)
		r.Route("/registry", func(r chi.Router) {
			r.Get("/stores", s.listStores)
			r.Post("/stores", s.saveStore)
			r.Put("/stores/{id}", s.saveStore)
			r.Delete("/stores/{id}", s.deleteStore)
			r.Get("/labels", s.listLabels)
			r.Post("/labels", s.saveLabel)
			r.Put("/labels/{id}", s.saveLabel)
			r.Delete("/labels/{id}", s.deleteLabel)
			s.routePeople(r)
			s.routeBoxes(r)
			r.Get("/options/{collection}/{field}", s.listOptions)
			r.Post("/options/{collection}/{field}", s.addOption)
			r.Put("/options/{collection}/{field}", s.renameOption)
			r.Delete("/options/{collection}/{field}", s.deleteOption)
		})
		r.Get("/discogs/releases/{id}", s.discogsRelease)
		r.Route("/{c}", func(r chi.Router) {
			r.Use(s.withCollection)
			r.Get("/schema", s.schema)
			r.Get("/stats", s.stats)
			r.Get("/export", s.export)
			r.Post("/import", s.importFile)
			r.Get("/items", s.listItems)
			r.Post("/items", s.createItem)
			r.Route("/items/{id}", func(r chi.Router) {
				r.Get("/", s.getItem)
				r.Put("/", s.updateItem)
				r.Patch("/", s.patchItem)
				r.Delete("/", s.deleteItem)
				r.Post("/image", s.setImage)
				r.Delete("/image", s.deleteImage)
				r.Put("/{side:spine|back}", s.setSide)
				r.Delete("/{side:spine|back}", s.deleteSide)
			})
		})
	})
	return r
}

// ---- helpers ----

func logger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		if r.URL.Path != "/healthz" {
			slog.Info("request", "method", r.Method, "path", r.URL.Path, "status", ww.Status())
		}
	})
}

func cacheForever(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, err error) {
	writeJSON(w, code, map[string]string{"error": err.Error()})
}

func (s *Server) withCollection(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c := collections.Get(chi.URLParam(r, "c"))
		if c == nil {
			fail(w, http.StatusNotFound, errors.New("coleção desconhecida"))
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, c)))
	})
}

func col(r *http.Request) *collections.Collection {
	return r.Context().Value(ctxKey{}).(*collections.Collection)
}

type imageJSON struct {
	URL      string `json:"url"`
	Thumb    string `json:"thumb"`
	Cached   bool   `json:"cached"`             // stored locally (an uploaded file wins over the URL)
	Fallback string `json:"fallback,omitempty"` // remote URL used if the local file is missing
}

type itemJSON struct {
	*store.Item
	Image *imageJSON `json:"image"`
	Spine string     `json:"spine,omitempty"`
	Back  string     `json:"back,omitempty"`
}

func present(it *store.Item) itemJSON {
	out := itemJSON{Item: it}
	version := "?v=" + strconv.FormatInt(it.UpdatedAt.Unix(), 10)
	if it.SpinePath != "" {
		out.Spine = "/media/" + it.SpinePath + version
	}
	if it.BackPath != "" {
		out.Back = "/media/" + it.BackPath + version
	}
	switch {
	case it.ImagePath != "":
		// files are named after the item and replaced in place, so the version goes in the URL (media is cached forever)
		v := version
		out.Image = &imageJSON{URL: "/media/" + it.ImagePath + v, Thumb: "/media/" + media.Thumb(it.ImagePath) + v, Cached: true}
		out.Image.Fallback, _ = it.Data["image_url"].(string)
	default:
		if u, _ := it.Data["image_url"].(string); u != "" {
			out.Image = &imageJSON{URL: u, Thumb: u}
		}
	}
	return out
}

func decode(r *http.Request) (map[string]any, error) {
	var in map[string]any
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(&in); err != nil {
		return nil, fmt.Errorf("json inválido: %w", err)
	}
	if d, ok := in["data"].(map[string]any); ok { // accept {"data": {...}} too
		in = d
	}
	return in, nil
}

// ---- handlers ----

func (s *Server) listCollections(w http.ResponseWriter, r *http.Request) {
	type entry struct {
		*collections.Collection
		Count int     `json:"count"`
		Spent float64 `json:"spent"`
	}
	out := []entry{}
	for _, c := range collections.All() {
		n, sp, err := s.st.Count(r.Context(), c.Key)
		if err != nil {
			fail(w, 500, err)
			return
		}
		out = append(out, entry{c, n, sp})
	}
	writeJSON(w, 200, out)
}

func (s *Server) overview(w http.ResponseWriter, r *http.Request) {
	type entry struct {
		Key   string  `json:"key"`
		Label string  `json:"label"`
		Count int     `json:"count"`
		Spent float64 `json:"spent"`
	}
	out := struct {
		Collections []entry `json:"collections"`
		Total       int     `json:"total"`
		Spent       float64 `json:"spent"`
	}{Collections: []entry{}}
	for _, c := range collections.All() {
		n, sp, err := s.st.Count(r.Context(), c.Key)
		if err != nil {
			fail(w, 500, err)
			return
		}
		out.Collections = append(out.Collections, entry{c.Key, c.Label, n, sp})
		out.Total += n
		out.Spent += sp
	}
	writeJSON(w, 200, out)
}

func (s *Server) options(c *collections.Collection, ctx context.Context) *collections.Collection {
	return c.WithOptions(func(fl collections.Field) []string {
		switch fl.Input {
		case collections.InStore:
			var out []string
			shops, _ := s.st.ListStores(ctx)
			for _, x := range shops {
				out = append(out, x.Name)
			}
			return out
		case collections.InPerson:
			var out []string
			if p, ok := peopleOf(c, fl.Key); ok {
				ps, _ := s.st.ListPeople(ctx, p)
				for _, x := range ps {
					out = append(out, x.Name)
				}
			}
			return out
		case collections.InLabel:
			var out []string
			ls, _ := s.st.ListLabels(ctx)
			for _, x := range ls {
				out = append(out, x.Name)
			}
			return out
		case collections.InBox:
			var out []string
			boxes, _ := s.st.ListBoxes(ctx)
			for _, x := range boxes {
				out = append(out, x.Name)
			}
			return out
		}
		return s.st.Options(ctx, c.Key, fl.Key) // pick lists: database only
	})
}

func (s *Server) schema(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, s.options(col(r), r.Context()))
}

func (s *Server) stats(w http.ResponseWriter, r *http.Request) {
	st, err := s.st.Stats(r.Context(), col(r))
	if err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 200, st)
}

func (s *Server) listItems(w http.ResponseWriter, r *http.Request) {
	c := col(r)
	q := r.URL.Query()
	filters := map[string]string{}
	for k, v := range q {
		if strings.HasPrefix(k, "f.") && len(v) > 0 {
			filters[strings.TrimPrefix(k, "f.")] = v[0]
		}
	}
	page, _ := strconv.Atoi(q.Get("page"))
	per, _ := strconv.Atoi(q.Get("per_page"))
	items, total, err := s.st.List(r.Context(), store.ListParams{Collection: c, Q: q.Get("q"), Filters: filters, Pending: q.Get("pending"), Gift: q.Get("gift"), Spine: q.Get("spine"), Cover: q.Get("cover"), Spotify: q.Get("spotify"), Sort: q.Get("sort"), Page: page, PerPage: per})
	if err != nil {
		fail(w, 500, err)
		return
	}
	out := make([]itemJSON, len(items))
	for i, it := range items {
		out[i] = present(it)
	}
	writeJSON(w, 200, map[string]any{"items": out, "total": total, "page": max(page, 1), "per_page": per})
}

func (s *Server) createItem(w http.ResponseWriter, r *http.Request) {
	c := col(r)
	in, err := decode(r)
	if err != nil {
		fail(w, 400, err)
		return
	}
	data, err := c.Coerce(in)
	if err != nil {
		fail(w, 422, err)
		return
	}
	if err := s.checkStrict(r.Context(), c, data); err != nil {
		fail(w, 422, err)
		return
	}
	s.finalize(r.Context(), c, data, true)
	wanted, _ := data["box_position"].(float64)
	it, err := s.st.Create(r.Context(), c, data)
	if err != nil {
		fail(w, 500, err)
		return
	}
	if box := boxOf(it); c.Key == "book" && box != "" {
		s.arrangeBox(r.Context(), box, it.ID, int(wanted))
		if fresh, err := s.st.Get(r.Context(), c.Key, it.ID); err == nil {
			it = fresh
		}
	}
	if it, err = s.cacheItemImage(r.Context(), c, it); err != nil {
		slog.Warn("cache image", "id", it.ID, "err", err)
	}
	out := struct {
		itemJSON
		Discogs *syncResult `json:"discogs,omitempty"`
	}{itemJSON: present(it)}
	if c.Key == "vinyl" {
		out.Discogs = s.syncDiscogs(r.Context(), data)
		s.spotifyAfterSave(it)
	}
	writeJSON(w, 201, out)
}

func (s *Server) getItem(w http.ResponseWriter, r *http.Request) {
	it, err := s.st.Get(r.Context(), col(r).Key, chi.URLParam(r, "id"))
	if err != nil {
		s.storeErr(w, err)
		return
	}
	writeJSON(w, 200, present(it))
}

func (s *Server) storeErr(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		fail(w, 404, errors.New("item não encontrado"))
		return
	}
	fail(w, 500, err)
}

func (s *Server) updateItem(w http.ResponseWriter, r *http.Request) { s.update(w, r, false) }
func (s *Server) patchItem(w http.ResponseWriter, r *http.Request)  { s.update(w, r, true) }

func (s *Server) update(w http.ResponseWriter, r *http.Request, merge bool) {
	c := col(r)
	id := chi.URLParam(r, "id")
	in, err := decode(r)
	if err != nil {
		fail(w, 400, err)
		return
	}
	if merge {
		cur, err := s.st.Get(r.Context(), c.Key, id)
		if err != nil {
			s.storeErr(w, err)
			return
		}
		for k, v := range in {
			if v == nil || v == "" {
				delete(cur.Data, k) // null/"" clears a field
				continue
			}
			cur.Data[k] = v
		}
		in = cur.Data
	}
	data, err := c.Coerce(in)
	if err != nil {
		fail(w, 422, err)
		return
	}
	if err := s.checkStrict(r.Context(), c, data); err != nil {
		fail(w, 422, err)
		return
	}
	s.finalize(r.Context(), c, data, false)
	var oldBox string
	var oldPosition float64
	if c.Key == "book" {
		if cur, err := s.st.Get(r.Context(), c.Key, id); err == nil {
			oldBox, oldPosition = boxOf(cur), boxPosition(cur)
		}
	}
	it, err := s.st.Update(r.Context(), c, id, data)
	if err != nil {
		s.storeErr(w, err)
		return
	}
	if box, wanted := boxOf(it), boxPosition(it); c.Key == "book" && (box != oldBox || wanted != oldPosition) {
		if box != "" {
			s.arrangeBox(r.Context(), box, it.ID, int(wanted))
		}
		if oldBox != "" && oldBox != box {
			s.arrangeBox(r.Context(), oldBox, "", 0)
		}
		if fresh, err := s.st.Get(r.Context(), c.Key, id); err == nil {
			it = fresh
		}
	}
	s.spotifyAfterSave(it)
	writeJSON(w, 200, present(it))
}

func (s *Server) deleteItem(w http.ResponseWriter, r *http.Request) {
	if err := s.removeItem(r.Context(), col(r).Key, chi.URLParam(r, "id")); err != nil {
		s.storeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// removeItem deletes an item with its pictures and closes the gap it leaves in a box.
func (s *Server) removeItem(ctx context.Context, collection, id string) error {
	it, err := s.st.Delete(ctx, collection, id)
	if err != nil {
		return err
	}
	s.media.Remove(it.ImagePath)
	s.media.Remove(it.SpinePath)
	s.media.Remove(it.BackPath)
	if box := boxOf(it); box != "" {
		s.arrangeBox(ctx, box, "", 0)
	}
	return nil
}

// setImage accepts a multipart "file" or a JSON body {"url": "..."} which is downloaded and cached locally.
func (s *Server) setImage(w http.ResponseWriter, r *http.Request) {
	c := col(r)
	id := chi.URLParam(r, "id")
	it, err := s.st.Get(r.Context(), c.Key, id)
	if err != nil {
		s.storeErr(w, err)
		return
	}
	var src io.Reader
	if strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		var body struct {
			URL string `json:"url"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			fail(w, 400, err)
			return
		}
		if body.URL == "" {
			body.URL, _ = it.Data["image_url"].(string)
		}
		rc, err := media.Fetch(body.URL)
		if err != nil {
			fail(w, 502, err)
			return
		}
		defer rc.Close()
		src = rc
	} else {
		r.Body = http.MaxBytesReader(w, r.Body, media.MaxBytes+1<<20)
		file, _, err := r.FormFile("file")
		if err != nil {
			fail(w, 400, errors.New("envie o arquivo no campo multipart 'file'"))
			return
		}
		defer file.Close()
		src = file
	}
	path, err := s.media.SaveAs(s.itemImageName(r.Context(), c, it), src)
	if err != nil {
		fail(w, 422, err)
		return
	}
	old := it.ImagePath
	if err := s.st.SetImagePath(r.Context(), id, path); err != nil {
		if path != old {
			s.media.Remove(path)
		}
		fail(w, 500, err)
		return
	}
	s.media.Replaced(old, path) // same name = the file was replaced in place
	it, _ = s.st.Get(r.Context(), c.Key, id)
	writeJSON(w, 200, present(it))
}

func (s *Server) deleteImage(w http.ResponseWriter, r *http.Request) {
	c := col(r)
	id := chi.URLParam(r, "id")
	it, err := s.st.Get(r.Context(), c.Key, id)
	if err != nil {
		s.storeErr(w, err)
		return
	}
	if err := s.st.SetImagePath(r.Context(), id, ""); err != nil {
		fail(w, 500, err)
		return
	}
	s.media.Remove(it.ImagePath)
	w.WriteHeader(http.StatusNoContent)
}

// sideItem loads the book a spine or back cover photo belongs to (only books have them).
func (s *Server) sideItem(w http.ResponseWriter, r *http.Request) (it *store.Item, current string, ok bool) {
	if col(r).Key != "book" {
		fail(w, 404, errors.New("só livros têm lombada e contracapa"))
		return nil, "", false
	}
	it, err := s.st.Get(r.Context(), col(r).Key, chi.URLParam(r, "id"))
	if err != nil {
		s.storeErr(w, err)
		return nil, "", false
	}
	if chi.URLParam(r, "side") == "back" {
		return it, it.BackPath, true
	}
	return it, it.SpinePath, true
}

func (s *Server) setSidePath(r *http.Request, id, path string) error {
	if chi.URLParam(r, "side") == "back" {
		return s.st.SetBackPath(r.Context(), id, path)
	}
	return s.st.SetSpinePath(r.Context(), id, path)
}

// setSide stores the multipart "file" as the photo of the spine or back cover (cropped by the client).
func (s *Server) setSide(w http.ResponseWriter, r *http.Request) {
	it, old, ok := s.sideItem(w, r)
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, media.MaxBytes+1<<20)
	file, _, err := r.FormFile("file")
	if err != nil {
		fail(w, 400, errors.New("envie o arquivo no campo multipart 'file'"))
		return
	}
	defer file.Close()
	suffix := map[string]string{"spine": "_lombada", "back": "_contracapa"}[chi.URLParam(r, "side")]
	path, err := s.media.SaveAs(s.itemImageName(r.Context(), col(r), it)+suffix, file)
	if err != nil {
		fail(w, 422, err)
		return
	}
	if err := s.setSidePath(r, it.ID, path); err != nil {
		if path != old {
			s.media.Remove(path)
		}
		fail(w, 500, err)
		return
	}
	s.media.Replaced(old, path)
	saved, err := s.st.Get(r.Context(), col(r).Key, it.ID)
	if err != nil {
		s.storeErr(w, err)
		return
	}
	writeJSON(w, 200, present(saved))
}

func (s *Server) deleteSide(w http.ResponseWriter, r *http.Request) {
	it, old, ok := s.sideItem(w, r)
	if !ok {
		return
	}
	if err := s.setSidePath(r, it.ID, ""); err != nil {
		fail(w, 500, err)
		return
	}
	s.media.Remove(old)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) export(w http.ResponseWriter, r *http.Request) {
	c := col(r)
	format := r.URL.Query().Get("format")
	if format == "" {
		format = "csv"
	}
	items, err := s.st.All(r.Context(), c)
	if err != nil {
		fail(w, 500, err)
		return
	}
	var buf bytes.Buffer
	ct, ext, err := transfer.Export(c, items, format, &buf)
	if err != nil {
		fail(w, 400, err)
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="calm-%s.%s"`, c.Key, ext))
	w.Write(buf.Bytes())
}

type importError struct {
	Line  int    `json:"line"`
	Title string `json:"title,omitempty"`
	Error string `json:"error"`
}

type importResult struct {
	DryRun     bool             `json:"dry_run"`
	Sheet      string           `json:"sheet,omitempty"`
	Total      int              `json:"total"`
	Created    int              `json:"created"`
	Duplicates int              `json:"duplicates"`
	Errors     []importError    `json:"errors"`
	Mapped     []string         `json:"mapped_columns"`
	Missing    []string         `json:"missing_columns"`
	Preview    []map[string]any `json:"preview"`
}

func (s *Server) importFile(w http.ResponseWriter, r *http.Request) {
	c := col(r)
	r.Body = http.MaxBytesReader(w, r.Body, 64<<20)
	file, hdr, err := r.FormFile("file")
	if err != nil {
		fail(w, 400, errors.New("envie o arquivo no campo multipart 'file'"))
		return
	}
	defer file.Close()
	// r is a copy made by the middleware, so net/http does not remove the files it spilled to disk
	defer func() { _ = r.MultipartForm.RemoveAll() }()
	dry := r.URL.Query().Get("dry_run") == "true" || r.URL.Query().Get("dry_run") == "1"
	skipDup := r.URL.Query().Get("skip_duplicates") != "false"

	parsed, err := transfer.Parse(c, hdr.Filename, file)
	if err != nil {
		fail(w, 422, err)
		return
	}
	existing, err := s.st.All(r.Context(), c)
	if err != nil {
		fail(w, 500, err)
		return
	}
	seen := map[string]bool{}
	for _, it := range existing {
		seen[c.DedupeKey(it.Data)] = true
	}
	res := importResult{DryRun: dry, Sheet: parsed.Sheet, Total: len(parsed.Rows), Errors: []importError{}, Mapped: parsed.Mapped,
		Missing: parsed.Missing, Preview: []map[string]any{}}
	var batch []map[string]any
	for _, row := range parsed.Rows {
		data, err := c.Coerce(row.Data)
		if err != nil {
			t, _ := row.Data["title"].(string)
			res.Errors = append(res.Errors, importError{row.Line, t, err.Error()})
			continue
		}
		s.finalize(r.Context(), c, data, true)
		key := c.DedupeKey(data)
		if seen[key] && skipDup {
			res.Duplicates++
			continue
		}
		batch = append(batch, data)
		if len(res.Preview) < 5 {
			res.Preview = append(res.Preview, data)
		}
	}
	res.Created = len(batch)
	if !dry && len(batch) > 0 {
		if err := s.st.CreateMany(r.Context(), c, batch); err != nil {
			fail(w, 500, err)
			return
		}
	}
	writeJSON(w, 200, res)
}

// ---- Discogs integration ----

const discogsKey = "discogs_token"

func (s *Server) discogsToken(ctx context.Context) (token, source string) {
	if t := s.st.Setting(ctx, discogsKey); t != "" {
		return t, "settings"
	}
	if t := os.Getenv("CALM_DISCOGS_TOKEN"); t != "" {
		return t, "env"
	}
	return "", ""
}

func (s *Server) discogsClient(ctx context.Context) (*discogs.Client, error) {
	t, _ := s.discogsToken(ctx)
	if t == "" {
		return nil, discogs.ErrNoToken
	}
	return discogs.New(t), nil
}

func (s *Server) discogsFail(w http.ResponseWriter, err error) {
	code := http.StatusBadGateway
	if errors.Is(err, discogs.ErrNoToken) {
		code = http.StatusPreconditionFailed
	}
	fail(w, code, err)
}

// discogsStatus never returns the token itself, only whether one is configured and valid.
func (s *Server) discogsStatus(w http.ResponseWriter, r *http.Request) {
	t, src := s.discogsToken(r.Context())
	out := map[string]any{"configured": t != "", "source": src}
	if t != "" {
		if user, err := discogs.New(t).Identity(r.Context()); err != nil {
			out["error"] = err.Error()
		} else {
			out["username"] = user
		}
	}
	writeJSON(w, 200, out)
}

func (s *Server) discogsSave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil || strings.TrimSpace(body.Token) == "" {
		fail(w, 400, errors.New("informe o token"))
		return
	}
	tok := strings.TrimSpace(body.Token)
	user, err := discogs.New(tok).Identity(r.Context())
	if err != nil {
		fail(w, 422, err)
		return
	}
	if err := s.st.SetSetting(r.Context(), discogsKey, tok); err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 200, map[string]any{"configured": true, "source": "settings", "username": user})
}

func (s *Server) discogsRemove(w http.ResponseWriter, r *http.Request) {
	if err := s.st.SetSetting(r.Context(), discogsKey, ""); err != nil {
		fail(w, 500, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) discogsSearch(w http.ResponseWriter, r *http.Request) {
	cl, err := s.discogsClient(r.Context())
	if err != nil {
		s.discogsFail(w, err)
		return
	}
	artist, title := strings.TrimSpace(r.URL.Query().Get("artist")), strings.TrimSpace(r.URL.Query().Get("title"))
	if artist == "" && title == "" {
		fail(w, 400, errors.New("informe artista e/ou álbum"))
		return
	}
	res, err := cl.Search(r.Context(), artist, title)
	if err != nil {
		s.discogsFail(w, err)
		return
	}
	if res == nil {
		res = []discogs.Result{}
	}
	writeJSON(w, 200, map[string]any{"results": res})
}

func (s *Server) discogsRelease(w http.ResponseWriter, r *http.Request) {
	cl, err := s.discogsClient(r.Context())
	if err != nil {
		s.discogsFail(w, err)
		return
	}
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		fail(w, 400, errors.New("id inválido"))
		return
	}
	vinyl := s.options(collections.Get("vinyl"), r.Context())
	data, err := cl.Release(r.Context(), id, vinyl.Field("genres").Options)
	if err != nil {
		s.discogsFail(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"data": data})
}

// ---- business rules ----

// finalize applies the derived fields and keeps the registries consistent with the item.
func (s *Server) finalize(ctx context.Context, c *collections.Collection, data map[string]any, create bool) {
	s.registerOptions(ctx, c, data)
	if c.Key == "book" {
		s.prepareBook(ctx, data)
	}
	if c.Key != "vinyl" {
		return
	}
	if name, _ := data["store"].(string); name != "" {
		kind := "loja"
		if p, ok := data["price"].(float64); ok && p == 0 {
			kind = "amigo" // zero price = gift, so it came from a friend
		}
		_, _ = s.st.CreateStore(ctx, store.Shop{Name: name, Kind: kind}) // no-op if it already exists
	}
	country := ""
	if name, _ := data["label"].(string); name != "" {
		given, _ := data["label_country"].(string)
		if l, err := s.st.LabelByName(ctx, name); err == nil {
			country = l.Country
			if country == "" && given != "" { // registry did not know the country yet
				_, _ = s.st.UpdateLabel(ctx, l.ID, store.Label{Name: l.Name, Country: given})
				country = given
			}
			data["label"] = l.Name
		} else {
			if nl, err := s.st.CreateLabel(ctx, store.Label{Name: name, Country: given}); err == nil {
				go func() { _ = s.fetchLabelImage(context.Background(), *nl) }() // best effort
			}
			country = given
		}
	} else {
		delete(data, "label_country")
	}
	c.Derived(data, country)
}

// backfill recomputes derived fields of existing vinyl records (idempotent).
func (s *Server) backfill(ctx context.Context) {
	c := collections.Get("vinyl")
	items, err := s.st.All(ctx, c)
	if err != nil {
		return
	}
	for _, it := range items {
		before, _ := json.Marshal(it.Data)
		data := map[string]any{}
		for k, v := range it.Data {
			data[k] = v
		}
		s.finalize(ctx, c, data, false)
		if after, _ := json.Marshal(data); string(before) != string(after) {
			if _, err := s.st.Update(ctx, c, it.ID, data); err != nil {
				slog.Warn("backfill", "id", it.ID, "err", err)
			}
		}
	}
}

// ---- registries ----

func decodeBody(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(v); err != nil {
		fail(w, 400, fmt.Errorf("json inválido: %w", err))
		return false
	}
	return true
}

func registryErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		fail(w, 404, errors.New("registro não encontrado"))
	case errors.Is(err, store.ErrDuplicate):
		fail(w, 409, err)
	case errors.Is(err, store.ErrInUse):
		fail(w, 409, err)
	default:
		fail(w, 500, err)
	}
}

func (s *Server) listStores(w http.ResponseWriter, r *http.Request) {
	out, err := s.st.ListStores(r.Context())
	if err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 200, out)
}

func (s *Server) saveStore(w http.ResponseWriter, r *http.Request) {
	var x store.Shop
	if !decodeBody(w, r, &x) {
		return
	}
	x.Name = strings.TrimSpace(x.Name)
	if x.Name == "" {
		fail(w, 422, errors.New("o nome é obrigatório"))
		return
	}
	if id := chi.URLParam(r, "id"); id != "" {
		prev, _ := s.st.StoreByID(r.Context(), id)
		if err := s.st.UpdateStore(r.Context(), id, x); err != nil {
			registryErr(w, err)
			return
		}
		x.ID = id
		if prev != nil && (prev.Image == "" || prev.Instagram != x.Instagram) {
			s.autoStoreImage(id, x.Instagram)
		}
		writeJSON(w, 200, x)
		return
	}
	res, err := s.st.CreateStore(r.Context(), x)
	if err != nil {
		registryErr(w, err)
		return
	}
	s.autoStoreImage(res.ID, x.Instagram)
	writeJSON(w, 201, res)
}

func (s *Server) deleteStore(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	old, _ := s.st.StoreByID(r.Context(), id)
	if err := s.st.DeleteStore(r.Context(), id); err != nil {
		registryErr(w, err)
		return
	}
	if old != nil {
		s.media.Remove(old.Image)
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) listLabels(w http.ResponseWriter, r *http.Request) {
	out, err := s.st.ListLabels(r.Context())
	if err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 200, out)
}

func (s *Server) saveLabel(w http.ResponseWriter, r *http.Request) {
	var x store.Label
	if !decodeBody(w, r, &x) {
		return
	}
	x.Name, x.Country = strings.TrimSpace(x.Name), strings.TrimSpace(x.Country)
	if x.Name == "" {
		fail(w, 422, errors.New("o nome é obrigatório"))
		return
	}
	ctx := r.Context()
	if id := chi.URLParam(r, "id"); id != "" {
		old, err := s.st.UpdateLabel(ctx, id, x)
		if err != nil {
			registryErr(w, err)
			return
		}
		s.rederiveLabel(ctx, old, x.Name)
		x.ID = id
		writeJSON(w, 200, x)
		return
	}
	res, err := s.st.CreateLabel(ctx, x)
	if err != nil {
		registryErr(w, err)
		return
	}
	writeJSON(w, 201, res)
}

// rederiveLabel re-applies the label's country and the edition rule to every disc that uses it.
func (s *Server) rederiveLabel(ctx context.Context, oldName, newName string) {
	c := collections.Get("vinyl")
	items, _ := s.st.All(ctx, c)
	for _, it := range items {
		if n, _ := it.Data["label"].(string); strings.EqualFold(n, oldName) {
			it.Data["label"] = newName
			s.finalize(ctx, c, it.Data, false)
			_, _ = s.st.Update(ctx, c, it.ID, it.Data)
		}
	}
}

func (s *Server) deleteLabel(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	old, _ := s.st.LabelByID(r.Context(), id)
	if err := s.st.DeleteLabel(r.Context(), id); err != nil {
		registryErr(w, err)
		return
	}
	if old != nil {
		s.media.Remove(old.Image)
	}
	w.WriteHeader(http.StatusNoContent)
}

type optionJSON struct {
	Value string `json:"value"`
	Count int    `json:"count"` // items using it
}

func (s *Server) optionField(w http.ResponseWriter, r *http.Request) (*collections.Collection, *collections.Field) {
	c := collections.Get(chi.URLParam(r, "collection"))
	if c == nil {
		fail(w, 404, errors.New("coleção desconhecida"))
		return nil, nil
	}
	fl := c.Field(chi.URLParam(r, "field"))
	if fl == nil || (fl.Input != collections.InSelect && fl.Input != collections.InMultiSelect) {
		fail(w, 404, errors.New("campo sem lista de opções"))
		return nil, nil
	}
	return c, fl
}

func (s *Server) listOptions(w http.ResponseWriter, r *http.Request) {
	c, fl := s.optionField(w, r)
	if c == nil {
		return
	}
	ctx := r.Context()
	counts := s.usageCounts(ctx, c, fl)
	out := []optionJSON{}
	for _, o := range s.options(c, ctx).Field(fl.Key).Options {
		out = append(out, optionJSON{Value: o, Count: counts[o]})
	}
	writeJSON(w, 200, out)
}

func (s *Server) addOption(w http.ResponseWriter, r *http.Request) {
	c, fl := s.optionField(w, r)
	if c == nil {
		return
	}
	var body struct {
		Value string `json:"value"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	v := strings.TrimSpace(body.Value)
	if v == "" {
		fail(w, 422, errors.New("informe o valor"))
		return
	}
	for _, o := range s.options(c, r.Context()).Field(fl.Key).Options {
		if collections.Normalize(o) == collections.Normalize(v) {
			fail(w, 409, store.ErrDuplicate)
			return
		}
	}
	if err := s.st.AddOption(r.Context(), c.Key, fl.Key, v); err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 201, optionJSON{Value: v})
}

func (s *Server) deleteOption(w http.ResponseWriter, r *http.Request) {
	c, fl := s.optionField(w, r)
	if c == nil {
		return
	}
	v := r.URL.Query().Get("value")
	if n := s.usageCounts(r.Context(), c, fl)[v]; n > 0 {
		fail(w, 409, fmt.Errorf("%w (%d itens)", store.ErrInUse, n))
		return
	}
	if err := s.st.DeleteOption(r.Context(), c.Key, fl.Key, v); err != nil {
		fail(w, 500, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- Discogs sync ----

type syncResult struct {
	Collection string `json:"collection,omitempty"` // added | already | error
	Wishlist   string `json:"wishlist,omitempty"`   // removed | absent | error
	Error      string `json:"error,omitempty"`
}

func (s *Server) discogsUser(ctx context.Context, token string) (string, error) {
	s.idMu.Lock()
	u := s.idCache[token]
	s.idMu.Unlock()
	if u != "" {
		return u, nil
	}
	u, err := discogs.New(token).Identity(ctx)
	if err != nil {
		return "", err
	}
	s.idMu.Lock()
	s.idCache[token] = u
	s.idMu.Unlock()
	return u, nil
}

// syncDiscogs runs after a vinyl is saved: the release goes into the user's Discogs
// collection and leaves the wantlist. Best effort — failures are reported, never block the save.
func (s *Server) syncDiscogs(ctx context.Context, data map[string]any) *syncResult {
	idStr, _ := data["discogs_id"].(string)
	id, err := strconv.Atoi(idStr)
	tok, _ := s.discogsToken(ctx)
	if err != nil || id == 0 || tok == "" {
		return nil
	}
	res := &syncResult{}
	user, err := s.discogsUser(ctx, tok)
	if err != nil {
		return &syncResult{Collection: "error", Error: err.Error()}
	}
	cl := discogs.New(tok)
	if st, err := cl.AddToCollection(ctx, user, id); err != nil {
		res.Collection, res.Error = "error", err.Error()
	} else {
		res.Collection = st
	}
	if removed, err := cl.RemoveFromWantlist(ctx, user, id); err != nil {
		res.Wishlist, res.Error = "error", err.Error()
	} else if removed {
		res.Wishlist = "removed"
		s.forgetWant(id)
	} else {
		res.Wishlist = "absent"
	}
	return res
}

const wantsPer = 48

// allWants loads the whole wantlist (Discogs cannot search it) and keeps it for a couple of minutes.
func (s *Server) allWants(ctx context.Context, tok string, fresh bool) ([]discogs.Want, error) {
	s.wantMu.Lock()
	defer s.wantMu.Unlock()
	if !fresh && time.Since(s.wantAt) < 2*time.Minute && s.wantItems != nil {
		return s.wantItems, nil
	}
	user, err := s.discogsUser(ctx, tok)
	if err != nil {
		return nil, err
	}
	cl := discogs.New(tok)
	var all []discogs.Want
	for page := 1; ; page++ {
		res, err := cl.Wants(ctx, user, page)
		if err != nil {
			return nil, err
		}
		all = append(all, res.Items...)
		if page >= res.Pages {
			break
		}
	}
	kept := all[:0]
	for _, w := range all {
		if t, gone := s.wantGone[w.ID]; gone && time.Since(t) < 15*time.Minute {
			continue // already removed; the Discogs list is stale
		}
		kept = append(kept, w)
	}
	s.wantItems, s.wantAt = kept, time.Now()
	return kept, nil
}

func (s *Server) discogsWants(w http.ResponseWriter, r *http.Request) {
	tok, _ := s.discogsToken(r.Context())
	if tok == "" {
		s.discogsFail(w, discogs.ErrNoToken)
		return
	}
	all, err := s.allWants(r.Context(), tok, r.URL.Query().Get("refresh") == "1")
	if err != nil {
		s.discogsFail(w, err)
		return
	}
	q := collections.Normalize(r.URL.Query().Get("q"))
	list := []discogs.Want{}
	for _, x := range all {
		hay := collections.Normalize(x.Artist + " " + x.Title + " " + x.Label + " " + strings.Join(x.Genres, " "))
		if q == "" || strings.Contains(hay, q) {
			list = append(list, x)
		}
	}
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	pages := max(1, (len(list)+wantsPer-1)/wantsPer)
	page = min(max(page, 1), pages)
	lo, hi := (page-1)*wantsPer, min(page*wantsPer, len(list))
	writeJSON(w, 200, discogs.WantPage{Items: list[lo:hi], Page: page, Pages: pages, Total: len(list)})
}

func (s *Server) discogsWantDelete(w http.ResponseWriter, r *http.Request) {
	tok, _ := s.discogsToken(r.Context())
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if tok == "" || err != nil {
		s.discogsFail(w, discogs.ErrNoToken)
		return
	}
	user, err := s.discogsUser(r.Context(), tok)
	if err != nil {
		s.discogsFail(w, err)
		return
	}
	if _, err := discogs.New(tok).RemoveFromWantlist(r.Context(), user, id); err != nil { // "not in wantlist" counts as done
		s.discogsFail(w, err)
		return
	}
	s.forgetWant(id)
	w.WriteHeader(http.StatusNoContent)
}

// ---- profile pictures (Instagram via Apify, labels via Discogs) ----

const apifyKey = "apify_token"

func (s *Server) apifyToken(ctx context.Context) string {
	if t := s.st.Setting(ctx, apifyKey); t != "" {
		return t
	}
	return os.Getenv("CALM_APIFY_TOKEN")
}

func (s *Server) apifyStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"configured": s.apifyToken(r.Context()) != ""})
}

func (s *Server) apifySave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Token string `json:"token"`
	}
	if !decodeBody(w, r, &body) || strings.TrimSpace(body.Token) == "" {
		fail(w, 400, errors.New("informe o token"))
		return
	}
	if err := s.st.SetSetting(r.Context(), apifyKey, strings.TrimSpace(body.Token)); err != nil {
		fail(w, 500, err)
		return
	}
	writeJSON(w, 200, map[string]any{"configured": true})
}

func (s *Server) apifyRemove(w http.ResponseWriter, r *http.Request) {
	_ = s.st.SetSetting(r.Context(), apifyKey, "")
	w.WriteHeader(http.StatusNoContent)
}

// storeRemoteImage downloads a picture, replaces the previous one and returns the new media path.
func (s *Server) storeRemoteImage(ctx context.Context, table, id, rawURL string) (string, error) {
	rc, err := media.Fetch(rawURL)
	if err != nil {
		return "", err
	}
	defer rc.Close()
	path, err := s.media.Save(table+"-"+id, rc)
	if err != nil {
		return "", err
	}
	old, err := s.st.SetImage(ctx, table, id, path)
	if err != nil {
		s.media.Remove(path)
		return "", err
	}
	s.media.Remove(old)
	return path, nil
}

func (s *Server) storeImage(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	shop, err := s.st.StoreByID(r.Context(), id)
	if err != nil {
		registryErr(w, err)
		return
	}
	user, err := apify.Username(shop.Instagram)
	if err != nil {
		fail(w, 422, err)
		return
	}
	pic, err := apify.New(s.apifyToken(r.Context())).ProfilePicture(r.Context(), user)
	if err != nil {
		code := 502
		if errors.Is(err, apify.ErrNoToken) {
			code = 412
		}
		fail(w, code, err)
		return
	}
	if _, err := s.storeRemoteImage(r.Context(), "stores", id, pic); err != nil {
		fail(w, 502, err)
		return
	}
	out, _ := s.st.StoreByID(r.Context(), id)
	writeJSON(w, 200, out)
}

func (s *Server) labelImage(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	l, err := s.st.LabelByID(r.Context(), id)
	if err != nil {
		registryErr(w, err)
		return
	}
	cl, err := s.discogsClient(r.Context())
	if err != nil {
		s.discogsFail(w, err)
		return
	}
	_, img, err := cl.LabelImage(r.Context(), l.Name)
	if err != nil {
		fail(w, 404, err)
		return
	}
	if _, err := s.storeRemoteImage(r.Context(), "labels", id, img); err != nil {
		fail(w, 502, err)
		return
	}
	out, _ := s.st.LabelByID(r.Context(), id)
	writeJSON(w, 200, out)
}

// isbnLookup fetches book metadata; ?country= picks the provider (Brasil → BrasilAPI, else Open Library).
func (s *Server) isbnLookup(w http.ResponseWriter, r *http.Request) {
	b, provider, err := s.books.Lookup(r.Context(), chi.URLParam(r, "isbn"), r.URL.Query().Get("country"))
	switch {
	case errors.Is(err, bookinfo.ErrInvalidISBN):
		fail(w, 422, err)
	case errors.Is(err, bookinfo.ErrNotFound):
		fail(w, 404, fmt.Errorf("ISBN não encontrado no %s", provider))
	case err != nil:
		fail(w, 502, err)
	default:
		writeJSON(w, 200, map[string]any{"provider": provider, "book": b})
	}
}

// ---- gifts and image cache ----

// itemImageName names an item picture "title_primary" (book: nome-do-livro_nome-do-autor; vinyl:
// album_artist; electronics: model_brand). Only the first primary value is used. A name already
// used by another item gets -2, -3…; the item's own current name is reused (replaced in place).
func (s *Server) itemImageName(ctx context.Context, c *collections.Collection, it *store.Item) string {
	first := func(v any) string {
		switch x := v.(type) {
		case string:
			return strings.TrimSpace(strings.Split(x, ";")[0])
		case []any:
			if len(x) > 0 {
				return fmt.Sprint(x[0])
			}
		case []string:
			if len(x) > 0 {
				return x[0]
			}
		}
		return ""
	}
	title := media.Slug(first(it.Data["title"]))
	if title == "" {
		return it.ID
	}
	base := title
	if who := media.Slug(first(it.Data[c.Primary])); who != "" && c.Primary != "title" {
		base += "_" + who
	}
	name := base
	for n := 2; s.st.ImageNameTaken(ctx, name, it.ID); n++ {
		name = fmt.Sprintf("%s-%d", base, n)
	}
	return name
}

// cacheItemImage downloads image_url to the server when there is no local file yet.
func (s *Server) cacheItemImage(ctx context.Context, c *collections.Collection, it *store.Item) (*store.Item, error) {
	u, _ := it.Data["image_url"].(string)
	if it.ImagePath != "" || u == "" {
		return it, nil
	}
	rc, err := media.Fetch(u)
	if err != nil {
		return it, err
	}
	defer rc.Close()
	path, err := s.media.SaveAs(s.itemImageName(ctx, c, it), rc)
	if err != nil {
		return it, err
	}
	if err := s.st.SetImagePath(ctx, it.ID, path); err != nil {
		s.media.Remove(path)
		return it, err
	}
	if fresh, err := s.st.Get(ctx, c.Key, it.ID); err == nil {
		return fresh, nil
	}
	return it, nil
}

// cacheAllImages stores, in the background, every remote cover that is not on the server yet.
func (s *Server) cacheAllImages() {
	ctx := context.Background()
	for _, key := range []string{"vinyl", "book", "comic", "electronic"} {
		c := collections.Get(key)
		items, err := s.st.All(ctx, c)
		if err != nil {
			continue
		}
		for _, it := range items {
			if it.ImagePath == "" && it.Data["image_url"] != nil {
				if _, err := s.cacheItemImage(ctx, c, it); err != nil {
					slog.Warn("cache image", "item", it.ID, "err", err)
				}
			}
		}
	}
	// label pictures from Discogs
	if tok, _ := s.discogsToken(ctx); tok != "" {
		labels, _ := s.st.ListLabels(ctx)
		for _, l := range labels {
			if l.Image == "" && l.Items > 0 {
				_ = s.fetchLabelImage(ctx, l) // best effort; paced by the shared Discogs limiter
			}
		}
	}
	slog.Info("image cache pass finished")
}

func (s *Server) fetchLabelImage(ctx context.Context, l store.Label) error {
	cl, err := s.discogsClient(ctx)
	if err != nil {
		return err
	}
	_, img, err := cl.LabelImage(ctx, l.Name)
	if err != nil {
		return err
	}
	_, err = s.storeRemoteImage(ctx, "labels", l.ID, img)
	return err
}

// uploadImage saves a user-supplied file as the picture of a store or label (replaces the current one).
func (s *Server) uploadImage(table string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")
		r.Body = http.MaxBytesReader(w, r.Body, media.MaxBytes+1<<20)
		file, _, err := r.FormFile("file")
		if err != nil {
			fail(w, 400, errors.New("envie o arquivo no campo multipart 'file'"))
			return
		}
		defer file.Close()
		path, err := s.media.Save(table+"-"+id, file)
		if err != nil {
			fail(w, 422, err)
			return
		}
		old, err := s.st.SetImage(r.Context(), table, id, path)
		if err != nil {
			s.media.Remove(path)
			registryErr(w, err)
			return
		}
		s.media.Remove(old)
		if table == "stores" {
			out, _ := s.st.StoreByID(r.Context(), id)
			writeJSON(w, 200, out)
		} else if p, ok := store.PeopleByKind(table); ok {
			out, _ := s.st.PersonByID(r.Context(), p, id)
			writeJSON(w, 200, out)
		} else {
			out, _ := s.st.LabelByID(r.Context(), id)
			writeJSON(w, 200, out)
		}
	}
}

// autoStoreImage fetches the Instagram picture in the background after a store is saved (best effort).
func (s *Server) autoStoreImage(id, instagram string) {
	ctx := context.Background()
	if strings.TrimSpace(instagram) == "" || s.apifyToken(ctx) == "" {
		return
	}
	go func() {
		user, err := apify.Username(instagram)
		if err != nil {
			return
		}
		pic, err := apify.New(s.apifyToken(ctx)).ProfilePicture(ctx, user)
		if err != nil {
			slog.Warn("instagram picture", "store", id, "err", err)
			return
		}
		if _, err := s.storeRemoteImage(ctx, "stores", id, pic); err != nil {
			slog.Warn("instagram picture", "store", id, "err", err)
		}
	}()
}

// forgetWant drops a release from the cached wantlist and remembers it as removed.
func (s *Server) forgetWant(id int) {
	s.wantMu.Lock()
	defer s.wantMu.Unlock()
	s.wantGone[id] = time.Now()
	kept := make([]discogs.Want, 0, len(s.wantItems))
	for _, w := range s.wantItems {
		if w.ID != id {
			kept = append(kept, w)
		}
	}
	s.wantItems = kept
}

// backfillTracklists adds the Discogs track list to existing discs, once, in the background.
func (s *Server) backfillTracklists() {
	const flag = "tracklists_backfill_v1"
	ctx := context.Background()
	tok, _ := s.discogsToken(ctx)
	if tok == "" || s.st.Setting(ctx, flag) != "" {
		return
	}
	cl := discogs.New(tok)
	c := collections.Get("vinyl")
	items, err := s.st.All(ctx, c)
	if err != nil {
		return
	}
	done, failed := 0, 0
	for _, it := range items {
		idStr, _ := it.Data["discogs_id"].(string)
		id, _ := strconv.Atoi(idStr)
		if id == 0 || it.Data["tracklist"] != nil {
			continue
		}
		tl, err := cl.Tracklist(ctx, id)
		if err != nil {
			failed++
			slog.Warn("tracklist", "item", it.ID, "err", err)
			time.Sleep(5 * time.Second)
			continue
		}
		if tl != "" {
			if fresh, err := s.st.Get(ctx, c.Key, it.ID); err == nil { // re-read: the user may have edited it meanwhile
				fresh.Data["tracklist"] = tl
				if _, err := s.st.Update(ctx, c, it.ID, fresh.Data); err == nil {
					done++
				}
			}
		}
	} // pacing: the shared Discogs limiter (ratelimit.Discogs)
	slog.Info("tracklists backfilled", "updated", done, "failed", failed)
	if failed == 0 {
		_ = s.st.SetSetting(ctx, flag, "1")
	}
}
