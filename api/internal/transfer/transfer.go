// Package transfer reads and writes CSV / XLSX / JSON catalogs.
package transfer

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"strings"

	"calm/api/internal/collections"
	"calm/api/internal/store"

	"github.com/xuri/excelize/v2"
)

// Row is a raw record keyed by field key. Values are strings (or []string for multi fields).
type Row struct {
	Line int
	Data map[string]any
}

type Parsed struct {
	Sheet   string   `json:"sheet,omitempty"`
	Mapped  []string `json:"mapped_columns"`  // field labels that were found
	Missing []string `json:"missing_columns"` // field labels not present in the file
	Rows    []Row    `json:"-"`
}

// Parse reads a file, detecting the format from its name.
func Parse(c *collections.Collection, filename string, r io.Reader) (*Parsed, error) {
	raw, err := io.ReadAll(io.LimitReader(r, 64<<20))
	if err != nil {
		return nil, err
	}
	switch name := strings.ToLower(filename); {
	case strings.HasSuffix(name, ".xlsx"), strings.HasSuffix(name, ".xlsm"):
		return parseXLSX(c, raw)
	case strings.HasSuffix(name, ".json"):
		return parseJSON(c, raw)
	case strings.HasSuffix(name, ".csv"), strings.HasSuffix(name, ".tsv"), strings.HasSuffix(name, ".txt"):
		return parseCSV(c, raw)
	}
	return nil, fmt.Errorf("formato não suportado: %q (use .xlsx, .csv ou .json)", filename)
}

func parseJSON(c *collections.Collection, raw []byte) (*Parsed, error) {
	var recs []map[string]any
	if err := json.Unmarshal(raw, &recs); err != nil {
		return nil, fmt.Errorf("json inválido: %w", err)
	}
	idx := c.HeaderIndex()
	p := &Parsed{}
	for i, rec := range recs {
		row := map[string]any{}
		for k, v := range rec {
			if fk, ok := idx[collections.Normalize(k)]; ok {
				row[fk] = v
			}
		}
		p.Rows = append(p.Rows, Row{Line: i + 1, Data: row})
	}
	return p, nil
}

func parseCSV(c *collections.Collection, raw []byte) (*Parsed, error) {
	raw = bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf"))
	first := raw
	if i := bytes.IndexByte(raw, '\n'); i >= 0 {
		first = raw[:i]
	}
	r := csv.NewReader(bytes.NewReader(raw))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true
	if bytes.Count(first, []byte(";")) > bytes.Count(first, []byte(",")) {
		r.Comma = ';'
	} else if bytes.Count(first, []byte("\t")) > bytes.Count(first, []byte(",")) {
		r.Comma = '\t'
	}
	grid, err := r.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("csv inválido: %w", err)
	}
	return fromGrid(c, "", grid)
}

func parseXLSX(c *collections.Collection, raw []byte) (*Parsed, error) {
	f, err := excelize.OpenReader(bytes.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("xlsx inválido: %w", err)
	}
	defer f.Close()
	var best *Parsed
	bestScore := 0
	for _, sheet := range f.GetSheetList() {
		grid, err := f.GetRows(sheet, excelize.Options{RawCellValue: true})
		if err != nil {
			continue
		}
		p, err := fromGrid(c, sheet, grid)
		if err != nil {
			continue
		}
		if score := len(p.Mapped)*10000 + len(p.Rows); score > bestScore {
			best, bestScore = p, score
		}
	}
	if best == nil {
		return nil, fmt.Errorf("nenhuma aba com uma coluna de título reconhecível (esperado algo como %q)", c.Field("title").Label)
	}
	return best, nil
}

// fromGrid finds the header row (first 15 rows), groups multi-column fields
// ("Autores | | " -> one field over 3 columns) and builds rows.
func fromGrid(c *collections.Collection, sheet string, grid [][]string) (*Parsed, error) {
	idx := c.HeaderIndex()
	type hdr struct {
		row    int
		groups map[string][]int // field key -> columns
	}
	var best *hdr
	for ri := 0; ri < len(grid) && ri < 15; ri++ {
		groups := map[string][]int{}
		cur := ""
		for ci, cell := range grid[ri] {
			if n := collections.Normalize(cell); n != "" {
				cur = idx[n] // "" if unknown: following blanks belong to an unknown column
				if cur != "" {
					if _, dup := groups[cur]; dup {
						cur = "" // repeated header: ignore
					}
				}
			}
			if cur != "" {
				groups[cur] = append(groups[cur], ci)
			}
		}
		if _, ok := groups["title"]; !ok {
			continue
		}
		if best == nil || len(groups) > len(best.groups) {
			best = &hdr{ri, groups}
		}
	}
	if best == nil || len(best.groups) < 2 {
		return nil, fmt.Errorf("cabeçalho não encontrado")
	}
	p := &Parsed{Sheet: sheet}
	for _, fl := range c.Fields {
		if _, ok := best.groups[fl.Key]; ok {
			p.Mapped = append(p.Mapped, fl.Label)
		} else {
			p.Missing = append(p.Missing, fl.Label)
		}
	}
	for ri := best.row + 1; ri < len(grid); ri++ {
		line := grid[ri]
		data := map[string]any{}
		for key, colsIdx := range best.groups {
			fl := c.Field(key)
			var vals []string
			for _, ci := range colsIdx {
				if ci < len(line) && strings.TrimSpace(line[ci]) != "" {
					vals = append(vals, strings.TrimSpace(line[ci]))
				}
			}
			if len(vals) == 0 {
				continue
			}
			if fl.Type == collections.Multi {
				data[key] = vals // each cell may still contain separators; Coerce splits them
				if len(vals) == 1 {
					data[key] = vals[0]
				}
			} else {
				data[key] = vals[0]
			}
		}
		if t, _ := data["title"].(string); t == "" {
			continue // blank or decorative row
		}
		p.Rows = append(p.Rows, Row{Line: ri + 1, Data: data})
	}
	return p, nil
}

// ---- export ----

func cell(fl collections.Field, v any) any {
	switch x := v.(type) {
	case nil:
		return ""
	case []string:
		return strings.Join(x, "; ")
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			parts[i] = fmt.Sprint(e)
		}
		return strings.Join(parts, "; ")
	case bool:
		if x {
			return "Sim"
		}
		return "Não"
	}
	return v
}

func Export(c *collections.Collection, items []*store.Item, format string, w io.Writer) (contentType, ext string, err error) {
	switch format {
	case "json":
		out := make([]map[string]any, len(items))
		for i, it := range items {
			out[i] = it.Data
		}
		enc := json.NewEncoder(w)
		enc.SetIndent("", "  ")
		return "application/json", "json", enc.Encode(out)
	case "xlsx":
		f := excelize.NewFile()
		defer f.Close()
		sh := "Sheet1"
		bold, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}})
		for ci, fl := range c.Fields {
			n, _ := excelize.CoordinatesToCellName(ci+1, 1)
			f.SetCellValue(sh, n, fl.Label)
			f.SetCellStyle(sh, n, n, bold)
		}
		for ri, it := range items {
			for ci, fl := range c.Fields {
				n, _ := excelize.CoordinatesToCellName(ci+1, ri+2)
				f.SetCellValue(sh, n, cell(fl, it.Data[fl.Key]))
			}
		}
		f.SetSheetName(sh, c.Label)
		f.SetPanes(c.Label, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"})
		return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx", f.Write(w)
	case "csv", "":
		if _, err := w.Write([]byte("\xef\xbb\xbf")); err != nil {
			return "", "", err
		}
		cw := csv.NewWriter(w)
		head := make([]string, len(c.Fields))
		for i, fl := range c.Fields {
			head[i] = fl.Label
		}
		cw.Write(head)
		for _, it := range items {
			rec := make([]string, len(c.Fields))
			for i, fl := range c.Fields {
				rec[i] = fmt.Sprint(cell(fl, it.Data[fl.Key]))
			}
			cw.Write(rec)
		}
		cw.Flush()
		return "text/csv; charset=utf-8", "csv", cw.Error()
	}
	return "", "", fmt.Errorf("formato desconhecido: %s", format)
}
