// Package collections declares the schema of every catalog (vinyl, books, ...).
// The schema drives validation, forms in the UI, import/export columns and stats.
package collections

import (
	"fmt"
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

type FieldType string

const (
	Text     FieldType = "text"
	LongText FieldType = "longtext"
	Number   FieldType = "number"
	Bool     FieldType = "bool"
	Date     FieldType = "date"
	Multi    FieldType = "multi"
	URL      FieldType = "url"
)

// Stat kinds produce a breakdown chart in the collection dashboard.
const (
	StatTop    = "top"    // top 10 values (horizontal bars)
	StatPie    = "pie"    // top 5 values (donut)
	StatYear   = "year"   // top 10 years by count (columns)
	StatDecade = "decade" // items per decade
	StatBool   = "bool"   // yes / no
)

// Input kinds drive the form widget.
const (
	InSelect      = "select"      // single dropdown (can create new values inline)
	InMultiSelect = "multiselect" // multi dropdown
	InStore       = "store"       // dropdown fed by the stores registry
	InLabel       = "label"       // dropdown fed by the labels registry
	InPerson      = "person"      // multi dropdown fed by a people registry (authors, artists)
	InBox         = "box"         // dropdown fed by the boxes registry (can create new values inline)
)

// Core keys are stored in real columns of the items table, the rest lives in the JSON attributes.
var coreKeys = map[string]bool{"title": true, "purchase_date": true, "price": true, "store": true, "notes": true, "image_url": true}

func IsCore(key string) bool { return coreKeys[key] }

type Field struct {
	Key     string    `json:"key"`
	Label   string    `json:"label"`
	Type    FieldType `json:"type"`
	Aliases []string  `json:"-"`
	Stats   []string  `json:"stats,omitempty"`  // dashboard breakdown kinds
	List    bool      `json:"list,omitempty"`   // show as a column in the table
	Filter  bool      `json:"filter,omitempty"` // offer as filter
	Clean   bool      `json:"-"`                // strip emoji decorations from imported values
	Sep     string    `json:"-"`                // multi separator (default ";")

	Max      int      `json:"max,omitempty"`     // max number of values for multi fields
	Options  []string `json:"options,omitempty"` // filled at runtime from the database (options table / registries)
	Input    string   `json:"input,omitempty"`   // dropdown kind, see In* constants
	Strict   bool     `json:"strict,omitempty"`  // options can only be created in the registry screens
	Hidden   bool     `json:"hidden,omitempty"`  // stored, but not shown in the form
	Computed bool     `json:"computed,omitempty"`
}

type Collection struct {
	Key      string  `json:"key"`
	Label    string  `json:"label"`
	Singular string  `json:"singular"`
	Primary  string  `json:"primary"` // field shown as subtitle and used for duplicate detection
	Fields   []Field `json:"fields"`
	Currency string  `json:"currency"` // display only
}

// WithOptions returns a copy of the collection where every dropdown field lists its options as
// returned by load(field) (database: options table or registry), sorted and unique.
// No option values live in code: a fresh install starts with empty lists.
func (c *Collection) WithOptions(load func(fl Field) []string) *Collection {
	cp := *c
	cp.Fields = append([]Field(nil), c.Fields...)
	for i, fl := range cp.Fields {
		if fl.Input == "" {
			continue
		}
		src := load(fl)
		seen := map[string]bool{}
		opts := []string{}
		for _, o := range src {
			if k := Normalize(o); k != "" && !seen[k] {
				seen[k] = true
				opts = append(opts, o)
			}
		}
		sort.Slice(opts, func(a, b int) bool { return Normalize(opts[a]) < Normalize(opts[b]) })
		cp.Fields[i].Options = opts
	}
	return &cp
}

// HasOptionList reports whether the field is a free pick list stored in the options table
// (as opposed to registry-backed inputs: store, label, person).
func (x Field) HasOptionList() bool { return x.Input == InSelect || x.Input == InMultiSelect }

// OptionFields lists the fields of the collection backed by the options table.
func (c *Collection) OptionFields() []Field {
	var out []Field
	for _, fl := range c.Fields {
		if fl.HasOptionList() {
			out = append(out, fl)
		}
	}
	return out
}

func (c *Collection) Field(key string) *Field {
	for i := range c.Fields {
		if c.Fields[i].Key == key {
			return &c.Fields[i]
		}
	}
	return nil
}

// ---- helpers to declare fields ----

func f(key, label string, t FieldType, aliases ...string) Field {
	return Field{Key: key, Label: label, Type: t, Aliases: aliases}
}
func (x Field) list() Field         { x.List = true; return x }
func (x Field) filter() Field       { x.Filter = true; return x }
func (x Field) stat(s string) Field { x.Stats = append(append([]string{}, x.Stats...), s); return x }
func (x Field) clean() Field        { x.Clean = true; return x }
func (x Field) sep(s string) Field  { x.Sep = s; return x }

// sel: single pick list (values in the options table, can be created inline).
func (x Field) sel() Field { x.Input = InSelect; return x }

// multi: multi pick list; strict = values must be registered beforehand (list screens / import).
func (x Field) multi(max int, strict bool) Field {
	x.Input, x.Max, x.Strict = InMultiSelect, max, strict
	return x
}

// box: dropdown of the boxes registry; a new name is registered when the book is saved.
func (x Field) box() Field              { x.Input = InBox; return x }
func (x Field) input(kind string) Field { x.Input, x.Strict = kind, true; return x }
func (x Field) hidden() Field           { x.Hidden = true; return x }
func (x Field) computed() Field         { x.Computed, x.Hidden = true, true; return x }

var vinyl = Collection{
	Key: "vinyl", Label: "Discos de Vinil", Singular: "Disco", Primary: "artists", Currency: "BRL",
	Fields: []Field{
		f("title", "Álbum", Text, "album", "name", "titulo").list(),
		f("artists", "Artistas", Multi, "artista").clean().list().filter().input(InPerson).stat(StatTop),
		f("country", "País", Text).clean().filter().sel().stat(StatPie),
		f("genres", "Gêneros", Multi, "genero", "generos").clean().list().filter().multi(3, true).stat(StatTop),
		f("format", "Formato", Text).clean().filter().sel().stat(StatPie),
		f("release_year", "Lançamento", Number, "ano", "ano original").list().stat(StatYear).stat(StatDecade),
		f("pressing_year", "Prensagem", Number, "ano de prensagem").stat(StatYear),
		f("first_pressing", "1ª prensagem", Bool, "1º prensagem?", "1a prensagem").computed().stat(StatBool),
		f("label", "Selo", Text).clean().filter().input(InLabel).stat(StatTop),
		f("label_country", "País do selo", Text).clean().computed().stat(StatPie),
		f("edition", "Edição", Text).clean().computed().stat(StatPie),
		f("store", "Onde comprei", Text, "como adquiri", "loja", "lojas").list().filter().input(InStore).stat(StatTop),
		f("price", "Valor", Number, "preco").list(),
		f("purchase_date", "Cadastrado em", Date, "cadastrado", "data de compra").list(),
		f("discogs_id", "Discogs ID", Text, "discogs release_id").hidden(),
		f("image_url", "Imagem", URL, "capa"),
		f("image_source", "Fonte da imagem", Text).hidden(),
		f("tracklist", "Faixas", LongText, "musicas", "tracklist").hidden(),
		f("notes", "Notas", LongText, "observacoes"),
	},
}

func bookLike(key, label, singular string, extra ...Field) Collection {
	fs := []Field{
		f("title", "Título", Text, "name", "nome", "titulo").list(),
		f("authors", "Autores", Multi, "autor").clean().list().filter().stat(StatTop),
		f("country", "País", Text).clean().filter().sel().stat(StatPie),
	}
	fs = append(fs, extra...)
	fs = append(fs,
		f("year", "Ano de publicação", Number, "ano da publicacao", "ano").list().stat(StatYear).stat(StatDecade),
		f("pages", "Páginas", Number, "no de paginas", "numero de paginas"),
		f("publisher", "Editora", Text).clean().filter().sel().stat(StatTop),
		f("read", "Lido", Bool).list().filter().stat(StatBool),
		f("purchase_date", "Cadastrado em", Date, "cadastrado").list(),
		f("image_url", "Capa", URL, "imagem"),
		f("notes", "Notas", LongText, "observacoes"),
	)
	return Collection{Key: key, Label: label, Singular: singular, Primary: "authors", Fields: fs, Currency: "BRL"}
}

// with returns a copy of the collection with the fields inserted after the one named after.
func (c Collection) with(after string, extra ...Field) Collection {
	i := slices.IndexFunc(c.Fields, func(fl Field) bool { return fl.Key == after })
	c.Fields = slices.Insert(c.Fields, i+1, extra...)
	return c
}

// withInput changes the form widget of one field (bookLike is shared with comics).
func withInput(c Collection, key, input string) Collection {
	c.Field(key).Input = input
	return c
}

var book = withInput(bookLike("book", "Livros", "Livro",
	f("types", "Tipos", Multi, "tipo").clean().filter().multi(0, false).stat(StatTop),
	f("tags", "Tags", Multi, "tag", "generos").clean().list().filter().multi(3, true).stat(StatTop),
	f("format", "Formato", Text).clean().filter().sel().stat(StatPie),
	f("isbn", "ISBN", Text),
), "authors", InPerson).with(
	"title", f("subtitle", "Subtítulo", Text, "subtitulo"),
	f("box", "Box", Text).filter().box(),
	f("box_position", "Posição no box", Number, "posicao no box"),
	f("reading", "Lendo", Bool).hidden(),
	f("favorite", "Favorito", Bool).hidden(),
)

var comic = bookLike("comic", "Quadrinhos", "HQ",
	f("tags", "Tags", Multi, "tag").clean().list().filter().multi(3, true).stat(StatTop),
	f("universe", "Universo", Text).clean().filter().sel().stat(StatTop),
)

var electronic = Collection{
	Key: "electronic", Label: "Eletrônicos", Singular: "Eletrônico", Primary: "brand", Currency: "BRL",
	Fields: []Field{
		f("title", "Modelo", Text, "model", "name", "nome").list(),
		f("brand", "Marca", Text).clean().list().filter().sel().stat(StatTop),
		f("type", "Tipo", Text).clean().list().filter().sel().stat(StatTop),
		f("category", "Categoria", Text).clean().list().filter().sel().stat(StatTop),
		f("status", "Status", Multi).clean().filter().sep(",").multi(0, false).stat(StatTop),
		f("owned", "Tenho", Bool, "i have").list().filter().stat(StatBool),
		f("price", "Preço médio", Number, "average price", "valor").list(),
		f("purchase_date", "Data de compra", Date, "purchase date").list(),
		f("store", "Onde comprei", Text, "loja").filter().sel(),
		f("serial", "Nº de série", Text),
		f("warranty_until", "Garantia até", Date),
		f("reference_link", "Link de referência", URL, "reference link"),
		f("image_url", "Imagem", URL),
		f("specs", "Especificações", LongText, "especificacoes"),
		f("notes", "Notas", LongText, "contexto"),
	},
}

var all = []*Collection{&vinyl, &book, &comic, &electronic}

func All() []*Collection { return all }

func Get(key string) *Collection {
	for _, c := range all {
		if c.Key == key {
			return c
		}
	}
	return nil
}

// ---- header normalisation and matching ----

// Normalize lowercases, strips accents, emoji and punctuation: "Nº de Páginas 📚" -> "nodepaginas".
func Normalize(s string) string {
	var b strings.Builder
	for _, r := range norm.NFKD.String(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(unicode.ToLower(r))
		}
	}
	return b.String()
}

// HeaderIndex maps a normalised header to a field key.
func (c *Collection) HeaderIndex() map[string]string {
	m := map[string]string{}
	for _, fl := range c.Fields {
		for _, n := range append([]string{fl.Key, fl.Label}, fl.Aliases...) {
			if k := Normalize(n); k != "" {
				if _, ok := m[k]; !ok {
					m[k] = fl.Key
				}
			}
		}
	}
	return m
}

// ---- value coercion ----

// stripDecor removes emoji / symbols and surrounding blanks from category-like values.
func stripDecor(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r == 0x200d || r == 0xfe0f || (r >= 0x1f1e6 && r <= 0x1f1ff):
		case unicode.Is(unicode.So, r) || unicode.Is(unicode.Sk, r):
		default:
			b.WriteRune(r)
		}
	}
	return strings.TrimSpace(b.String())
}

var dateLayouts = []string{
	time.RFC3339, "2006-01-02", "2006-01-02 15:04:05", "2006-01-02T15:04:05", "02/01/2006", "02/01/2006 15:04:05",
	"January 2, 2006", "2 January 2006", "Jan 2, 2006",
}

func parseDate(v any) (string, error) {
	switch x := v.(type) {
	case float64:
		return serialToDate(x)
	case string:
		s := strings.TrimSpace(x)
		for _, l := range dateLayouts {
			if t, err := time.Parse(l, s); err == nil {
				return t.Format("2006-01-02"), nil
			}
		}
		if n, err := strconv.ParseFloat(s, 64); err == nil {
			return serialToDate(n)
		}
	}
	return "", fmt.Errorf("data inválida: %v", v)
}

func serialToDate(n float64) (string, error) {
	if n < 20000 || n > 90000 {
		return "", fmt.Errorf("data inválida: %v", n)
	}
	t := time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC).Add(time.Duration(n * float64(24*time.Hour)))
	return t.Format("2006-01-02"), nil
}

func parseNumber(v any) (float64, error) {
	switch x := v.(type) {
	case float64:
		return x, nil
	case int:
		return float64(x), nil
	case string:
		s := strings.TrimSpace(x)
		s = strings.NewReplacer("R$", "", "$", "", " ", "").Replace(s)
		if strings.Contains(s, ",") { // pt-BR: 1.234,56
			s = strings.ReplaceAll(s, ".", "")
			s = strings.ReplaceAll(s, ",", ".")
		}
		n, err := strconv.ParseFloat(s, 64)
		if err == nil && !math.IsNaN(n) && !math.IsInf(n, 0) {
			return n, nil
		}
	}
	return 0, fmt.Errorf("número inválido: %v", v)
}

func parseBool(v any) (bool, error) {
	switch x := v.(type) {
	case bool:
		return x, nil
	case float64:
		return x != 0, nil
	case string:
		switch strings.ToLower(strings.TrimSpace(x)) {
		case "true", "1", "yes", "sim", "s", "y", "x", "lido", "✔", "checked":
			return true, nil
		case "false", "0", "no", "não", "nao", "n", "", "não lido", "nao lido", "unchecked":
			return false, nil
		}
	}
	return false, fmt.Errorf("booleano inválido: %v", v)
}

func toStrings(v any, sep string, clean bool) []string {
	var parts []string
	switch x := v.(type) {
	case []string:
		parts = x
	case []any:
		for _, e := range x {
			parts = append(parts, fmt.Sprint(e))
		}
	case string:
		parts = strings.Split(strings.ReplaceAll(x, ";", sep), sep) // ";" is always accepted
	case nil:
	default:
		parts = []string{fmt.Sprint(x)}
	}
	var out []string
	seen := map[string]bool{}
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if clean {
			p = stripDecor(p)
		}
		if p != "" && !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	return out
}

func isEmpty(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case string:
		return strings.TrimSpace(x) == ""
	case []any:
		return len(x) == 0
	case []string:
		return len(x) == 0
	}
	return false
}

// Coerce validates and normalises input against the schema. Unknown keys are dropped,
// empty values are omitted. Strings are accepted for every type (import path).
func (c *Collection) Coerce(in map[string]any) (map[string]any, error) {
	out := map[string]any{}
	for _, fl := range c.Fields {
		v, ok := in[fl.Key]
		if !ok || isEmpty(v) {
			continue
		}
		var err error
		switch fl.Type {
		case Number:
			out[fl.Key], err = parseNumber(v)
		case Bool:
			out[fl.Key], err = parseBool(v)
		case Date:
			out[fl.Key], err = parseDate(v)
		case Multi:
			sep := fl.Sep
			if sep == "" {
				sep = ";"
			}
			if l := toStrings(v, sep, fl.Clean); len(l) > 0 {
				if fl.Max > 0 && len(l) > fl.Max {
					return nil, fmt.Errorf("%s: no máximo %d valores", fl.Label, fl.Max)
				}
				out[fl.Key] = l
			}
		default:
			s := strings.TrimSpace(fmt.Sprint(v))
			if fl.Clean {
				s = stripDecor(s)
			}
			if s != "" {
				out[fl.Key] = s
			}
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", fl.Label, err)
		}
	}
	if _, ok := out["title"]; !ok {
		return nil, fmt.Errorf("%s é obrigatório", c.Field("title").Label)
	}
	return out, nil
}

// DedupeKey identifies "the same item" during imports.
func (c *Collection) DedupeKey(data map[string]any) string {
	t, _ := data["title"].(string)
	p := ""
	switch x := data[c.Primary].(type) {
	case string:
		p = x
	case []string:
		if len(x) > 0 {
			p = x[0]
		}
	case []any:
		if len(x) > 0 {
			p = fmt.Sprint(x[0])
		}
	}
	return Normalize(t) + "|" + Normalize(p)
}
