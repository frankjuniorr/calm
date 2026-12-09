// calm is the command line client of the CALM API.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/spf13/cobra"
)

var (
	apiURL string
	output string
)

func api(method, path string, body io.Reader, ctype string) ([]byte, error) {
	req, err := http.NewRequest(method, strings.TrimRight(apiURL, "/")+path, body)
	if err != nil {
		return nil, err
	}
	if ctype != "" {
		req.Header.Set("Content-Type", ctype)
	}
	resp, err := (&http.Client{Timeout: 5 * time.Minute}).Do(req)
	if err != nil {
		return nil, fmt.Errorf("não consegui falar com a API em %s: %w", apiURL, err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		var e struct{ Error string }
		if json.Unmarshal(b, &e) == nil && e.Error != "" {
			return nil, fmt.Errorf("%s (HTTP %d)", e.Error, resp.StatusCode)
		}
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, b)
	}
	return b, nil
}

func pretty(b []byte) {
	var o any
	if err := json.Unmarshal(b, &o); err != nil {
		os.Stdout.Write(b) //nolint:errcheck // not JSON: print raw
		return
	}
	e := json.NewEncoder(os.Stdout)
	e.SetIndent("", "  ")
	e.SetEscapeHTML(false)
	_ = e.Encode(o)
}

var isoDate = regexp.MustCompile(`^(\d{4})-(\d{2})-(\d{2})$`)
var months = []string{"Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"}

// date turns 2026-08-27 into 27/Ago/2026; other strings pass through.
func date(s string) string {
	if m := isoDate.FindStringSubmatch(s); m != nil {
		if i, _ := strconv.Atoi(m[2]); i >= 1 && i <= 12 {
			return m[3] + "/" + months[i-1] + "/" + m[1]
		}
	}
	return s
}

// brl formats a value as Brazilian reais: R$ 1.234,56.
func brl(n float64) string {
	s := strconv.FormatFloat(n, 'f', 2, 64)
	whole, frac, _ := strings.Cut(s, ".")
	neg := strings.HasPrefix(whole, "-")
	whole = strings.TrimPrefix(whole, "-")
	var b strings.Builder
	for i, c := range whole {
		if i > 0 && (len(whole)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(c)
	}
	out := "R$ " + b.String() + "," + frac
	if neg {
		out = "-" + out
	}
	return out
}

func cell(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return date(x)
	case []any:
		p := make([]string, len(x))
		for i, e := range x {
			p[i] = fmt.Sprint(e)
		}
		return strings.Join(p, ", ")
	case float64:
		return fmt.Sprintf("%g", x)
	}
	return fmt.Sprint(v)
}

type item struct {
	ID   string
	Data map[string]any
}

func multipartFile(field, path string) (io.Reader, string, error) {
	f, err := os.Open(path) //nolint:gosec // G304: the user chooses which local file to upload
	if err != nil {
		return nil, "", err
	}
	defer f.Close()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, err := mw.CreateFormFile(field, filepath.Base(path))
	if err != nil {
		return nil, "", err
	}
	if _, err := io.Copy(fw, f); err != nil {
		return nil, "", err
	}
	if err := mw.Close(); err != nil {
		return nil, "", err
	}
	return &buf, mw.FormDataContentType(), nil
}

func main() {
	root := &cobra.Command{Use: "calm", Short: "CLI do CALM — Collection Archiving & Library Manager", SilenceUsage: true}
	def := os.Getenv("CALM_API_URL")
	if def == "" {
		def = "http://localhost:8088"
	}
	root.PersistentFlags().StringVar(&apiURL, "api", def, "URL base da API (env CALM_API_URL)")
	root.PersistentFlags().StringVarP(&output, "output", "o", "table", "saída: table|json")

	root.AddCommand(&cobra.Command{Use: "collections", Short: "Lista as coleções e totais", Args: cobra.NoArgs, RunE: func(cmd *cobra.Command, _ []string) error {
		b, err := api("GET", "/api/v1/collections", nil, "")
		if err != nil {
			return err
		}
		if output == "json" {
			pretty(b)
			return nil
		}
		var cs []struct {
			Key, Label string
			Count      int
			Spent      float64
		}
		if err := json.Unmarshal(b, &cs); err != nil {
			return err
		}
		tw := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
		fmt.Fprintln(tw, "KEY\tNOME\tITENS\tGASTO")
		for _, c := range cs {
			fmt.Fprintf(tw, "%s\t%s\t%d\t%s\n", c.Key, c.Label, c.Count, brl(c.Spent))
		}
		return tw.Flush()
	}})

	var q, sortBy string
	var per int
	var filters []string
	list := &cobra.Command{Use: "list <coleção>", Short: "Lista itens (vinyl|book|comic|electronic)", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, a []string) error {
		v := url.Values{"q": {q}, "sort": {sortBy}, "per_page": {fmt.Sprint(per)}}
		for _, f := range filters {
			k, val, _ := strings.Cut(f, "=")
			v.Set("f."+k, val)
		}
		b, err := api("GET", "/api/v1/"+a[0]+"/items?"+v.Encode(), nil, "")
		if err != nil {
			return err
		}
		if output == "json" {
			pretty(b)
			return nil
		}
		var r struct {
			Items []item
			Total int
		}
		if err := json.Unmarshal(b, &r); err != nil {
			return err
		}
		sb, _ := api("GET", "/api/v1/"+a[0]+"/schema", nil, "")
		var sc struct {
			Fields []struct {
				Key, Label string
				List       bool
			}
		}
		if err := json.Unmarshal(sb, &sc); err != nil {
			return err
		}
		tw := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
		head := []string{"ID"}
		var keys []string
		for _, f := range sc.Fields {
			if f.List {
				head = append(head, strings.ToUpper(f.Label))
				keys = append(keys, f.Key)
			}
		}
		fmt.Fprintln(tw, strings.Join(head, "\t"))
		for _, it := range r.Items {
			row := []string{it.ID[len(it.ID)-8:]}
			for _, k := range keys {
				if f, ok := it.Data[k].(float64); ok && k == "price" {
					row = append(row, brl(f))
					continue
				}
				row = append(row, cell(it.Data[k]))
			}
			fmt.Fprintln(tw, strings.Join(row, "\t"))
		}
		tw.Flush()
		fmt.Fprintf(os.Stderr, "%d de %d itens\n", len(r.Items), r.Total)
		return nil
	}}
	list.Flags().StringVarP(&q, "search", "s", "", "busca textual")
	list.Flags().StringVar(&sortBy, "sort", "", "campo de ordenação (prefixo - para decrescente)")
	list.Flags().IntVar(&per, "limit", 50, "máximo de itens")
	list.Flags().StringArrayVarP(&filters, "filter", "f", nil, "filtro campo=valor (repetível)")
	root.AddCommand(list)

	root.AddCommand(&cobra.Command{Use: "get <coleção> <id>", Short: "Mostra um item", Args: cobra.ExactArgs(2), RunE: func(cmd *cobra.Command, a []string) error {
		b, err := api("GET", "/api/v1/"+a[0]+"/items/"+a[1], nil, "")
		if err != nil {
			return err
		}
		pretty(b)
		return nil
	}})

	var sets []string
	add := &cobra.Command{Use: "add <coleção> -s campo=valor ...", Short: "Cria um item (listas separadas por ;)", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, a []string) error {
		return send("POST", "/api/v1/"+a[0]+"/items", sets)
	}}
	add.Flags().StringArrayVarP(&sets, "set", "s", nil, "campo=valor (repetível)")
	root.AddCommand(add)
	var esets []string
	edit := &cobra.Command{Use: "edit <coleção> <id> -s campo=valor ...", Short: "Altera campos de um item (valor vazio limpa o campo)", Args: cobra.ExactArgs(2), RunE: func(cmd *cobra.Command, a []string) error {
		return send("PATCH", "/api/v1/"+a[0]+"/items/"+a[1], esets)
	}}
	edit.Flags().StringArrayVarP(&esets, "set", "s", nil, "campo=valor (repetível)")
	root.AddCommand(edit)

	root.AddCommand(&cobra.Command{Use: "rm <coleção> <id>", Short: "Remove um item", Args: cobra.ExactArgs(2), RunE: func(cmd *cobra.Command, a []string) error {
		_, err := api("DELETE", "/api/v1/"+a[0]+"/items/"+a[1], nil, "")
		if err == nil {
			fmt.Println("removido")
		}
		return err
	}})

	root.AddCommand(&cobra.Command{Use: "stats <coleção>", Short: "Métricas da coleção", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, a []string) error {
		b, err := api("GET", "/api/v1/"+a[0]+"/stats", nil, "")
		if err != nil {
			return err
		}
		if output == "json" {
			pretty(b)
			return nil
		}
		var s struct {
			Total, Priced  int
			Spent, Average float64
			Breakdowns     []struct {
				Label, Kind string
				Data        []struct {
					Label string
					Count int
				}
			}
		}
		if err := json.Unmarshal(b, &s); err != nil {
			return err
		}
		fmt.Printf("Itens: %d   Gasto: %s   Média: %s\n", s.Total, brl(s.Spent), brl(s.Average))
		sort.SliceStable(s.Breakdowns, func(i, j int) bool { return s.Breakdowns[i].Kind == "top" && s.Breakdowns[j].Kind != "top" })
		for _, bd := range s.Breakdowns {
			if bd.Kind == "year" {
				continue
			}
			fmt.Printf("\n%s\n", bd.Label)
			for i, p := range bd.Data {
				if i == 5 {
					break
				}
				fmt.Printf("  %-32s %d\n", p.Label, p.Count)
			}
		}
		return nil
	}})

	var dry, keepDup bool
	imp := &cobra.Command{Use: "import <coleção> <arquivo.xlsx|csv|json>", Short: "Importa itens de um arquivo", Args: cobra.ExactArgs(2), RunE: func(cmd *cobra.Command, a []string) error {
		body, ct, err := multipartFile("file", a[1])
		if err != nil {
			return err
		}
		b, err := api("POST", fmt.Sprintf("/api/v1/%s/import?dry_run=%t&skip_duplicates=%t", a[0], dry, !keepDup), body, ct)
		if err != nil {
			return err
		}
		if output == "json" {
			pretty(b)
			return nil
		}
		var r struct {
			DryRun                     bool `json:"dry_run"`
			Total, Created, Duplicates int
			Errors                     []struct {
				Line         int
				Title, Error string
			}
		}
		if err := json.Unmarshal(b, &r); err != nil {
			return err
		}
		verb := "importados"
		if r.DryRun {
			verb = "seriam importados (dry-run)"
		}
		fmt.Printf("%d linhas: %d %s, %d duplicados ignorados, %d com erro\n", r.Total, r.Created, verb, r.Duplicates, len(r.Errors))
		for _, e := range r.Errors {
			fmt.Printf("  linha %d %q: %s\n", e.Line, e.Title, e.Error)
		}
		return nil
	}}
	imp.Flags().BoolVar(&dry, "dry-run", false, "só valida, não grava")
	imp.Flags().BoolVar(&keepDup, "keep-duplicates", false, "importa mesmo se o item já existir")
	root.AddCommand(imp)

	var format, out string
	exp := &cobra.Command{Use: "export <coleção>", Short: "Exporta a coleção (csv|xlsx|json)", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, a []string) error {
		b, err := api("GET", "/api/v1/"+a[0]+"/export?format="+format, nil, "")
		if err != nil {
			return err
		}
		if out == "" || out == "-" {
			_, err = os.Stdout.Write(b)
			return err
		}
		return os.WriteFile(out, b, 0o644)
	}}
	exp.Flags().StringVarP(&format, "format", "f", "csv", "csv|xlsx|json")
	exp.Flags().StringVar(&out, "out", "", "arquivo de saída (padrão: stdout)")
	root.AddCommand(exp)

	opts := &cobra.Command{Use: "options", Short: "Listas de valores (gêneros, tags, países, editoras...) e cadastros (lojas, selos, autores, artistas)"}
	opts.AddCommand(&cobra.Command{Use: "list <coleção> <campo>", Short: "Mostra os valores de uma lista e quantos itens usam cada um", Args: cobra.ExactArgs(2), RunE: func(cmd *cobra.Command, a []string) error {
		b, err := api("GET", "/api/v1/registry/options/"+url.PathEscape(a[0])+"/"+url.PathEscape(a[1]), nil, "")
		if err != nil {
			return err
		}
		if output == "json" {
			pretty(b)
			return nil
		}
		var list []struct {
			Value string
			Count int
		}
		if err := json.Unmarshal(b, &list); err != nil {
			return err
		}
		tw := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
		fmt.Fprintln(tw, "VALOR\tITENS")
		for _, o := range list {
			fmt.Fprintf(tw, "%s\t%d\n", o.Value, o.Count)
		}
		return tw.Flush()
	}})
	var listsOut string
	optExp := &cobra.Command{Use: "export", Short: "Exporta todas as listas e cadastros em JSON (formato aceito por `options import`)", Args: cobra.NoArgs, RunE: func(cmd *cobra.Command, _ []string) error {
		b, err := api("GET", "/api/v1/registry/export", nil, "")
		if err != nil {
			return err
		}
		if listsOut == "" || listsOut == "-" {
			pretty(b)
			return nil
		}
		return os.WriteFile(listsOut, b, 0o600)
	}}
	optExp.Flags().StringVar(&listsOut, "out", "", "arquivo de saída (padrão: stdout)")
	opts.AddCommand(optExp)
	opts.AddCommand(&cobra.Command{Use: "import <arquivo.json>", Short: "Importa listas e cadastros de um JSON (idempotente: ignora os que já existem)", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, a []string) error {
		raw, err := os.ReadFile(a[0]) //nolint:gosec // G304: the user chooses which local file to import
		if err != nil {
			return err
		}
		if !json.Valid(raw) {
			return fmt.Errorf("%s não é um JSON válido", a[0])
		}
		b, err := api("POST", "/api/v1/registry/import", bytes.NewReader(raw), "application/json")
		if err != nil {
			return err
		}
		if output == "json" {
			pretty(b)
			return nil
		}
		var r map[string]json.RawMessage
		if err := json.Unmarshal(b, &r); err != nil {
			return err
		}
		for _, k := range []string{"options", "stores", "labels", "authors", "artists"} {
			var c struct{ Added, Skipped int }
			if err := json.Unmarshal(r[k], &c); err != nil {
				return err
			}
			fmt.Printf("%-8s %4d adicionados, %4d já existiam\n", k, c.Added, c.Skipped)
		}
		var warns []string
		_ = json.Unmarshal(r["warnings"], &warns)
		for _, w := range warns {
			fmt.Println("aviso:", w)
		}
		return nil
	}})
	root.AddCommand(opts)

	img := &cobra.Command{Use: "image", Short: "Gerencia imagens dos itens"}
	img.AddCommand(&cobra.Command{Use: "set <coleção> <id> <arquivo>", Short: "Envia a imagem de um item", Args: cobra.ExactArgs(3), RunE: func(cmd *cobra.Command, a []string) error {
		body, ct, err := multipartFile("file", a[2])
		if err != nil {
			return err
		}
		_, err = api("POST", "/api/v1/"+a[0]+"/items/"+a[1]+"/image", body, ct)
		return err
	}})
	img.AddCommand(&cobra.Command{Use: "cache <coleção>", Short: "Baixa as imagens remotas (image_url) para o armazenamento local", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, a []string) error {
		b, err := api("GET", "/api/v1/"+a[0]+"/items?per_page=1000", nil, "")
		if err != nil {
			return err
		}
		var r struct {
			Items []struct {
				ID, Title string
				Data      map[string]any
				Image     *struct{ Cached bool }
			}
		}
		if err := json.Unmarshal(b, &r); err != nil {
			return err
		}
		ok, failed := 0, 0
		for _, it := range r.Items {
			u, _ := it.Data["image_url"].(string)
			if u == "" || (it.Image != nil && it.Image.Cached) {
				continue
			}
			if _, err := api("POST", "/api/v1/"+a[0]+"/items/"+it.ID+"/image", strings.NewReader(`{}`), "application/json"); err != nil {
				failed++
				fmt.Fprintf(os.Stderr, "falhou %q: %v\n", it.Data["title"], err)
				continue
			}
			ok++
			fmt.Printf("\r%d baixadas", ok)
		}
		fmt.Printf("\n%d baixadas, %d falhas\n", ok, failed)
		return nil
	}})
	root.AddCommand(img)

	if err := root.Execute(); err != nil {
		fmt.Fprintln(os.Stderr, "erro:", err)
		os.Exit(1)
	}
}

func parseSets(sets []string) map[string]any {
	m := map[string]any{}
	for _, s := range sets {
		k, v, _ := strings.Cut(s, "=")
		m[strings.TrimSpace(k)] = v
	}
	return m
}

func send(method, path string, sets []string) error {
	b, _ := json.Marshal(parseSets(sets))
	r, err := api(method, path, bytes.NewReader(b), "application/json")
	if err != nil {
		return err
	}
	pretty(r)
	return nil
}
