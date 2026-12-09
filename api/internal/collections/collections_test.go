package collections

import "testing"

func TestCoerce(t *testing.T) {
	c := Get("vinyl")
	got, err := c.Coerce(map[string]any{
		"title": " Disco Imaginário ", "artists": "Fulano Tavares; Zé Ninguém 🎤", "price": "R$ 1.234,50",
		"first_pressing": "TRUE", "purchase_date": "44313.5", "release_year": "1981", "bogus": "x",
	})
	if err != nil {
		t.Fatal(err)
	}
	if got["title"] != "Disco Imaginário" || got["price"] != 1234.5 || got["first_pressing"] != true || got["purchase_date"] != "2021-04-27" {
		t.Fatalf("unexpected: %#v", got)
	}
	if a := got["artists"].([]string); len(a) != 2 || a[1] != "Zé Ninguém" {
		t.Fatalf("artists: %#v", got["artists"])
	}
	if _, ok := got["bogus"]; ok {
		t.Fatal("unknown field kept")
	}
	if _, err := c.Coerce(map[string]any{"price": "1"}); err == nil {
		t.Fatal("missing title accepted")
	}
}

func TestNormalize(t *testing.T) {
	if n := Normalize("Nº de Páginas 📚"); n != "nodepaginas" {
		t.Fatal(n)
	}
}

func TestDerived(t *testing.T) {
	c := Get("vinyl")
	d := map[string]any{"release_year": 1981.0, "pressing_year": 1981.0}
	c.Derived(d, "Brasil")
	if d["first_pressing"] != true || d["edition"] != "Nacional" || d["label_country"] != "Brasil" {
		t.Fatalf("%#v", d)
	}
	d = map[string]any{"release_year": 1974.0, "pressing_year": 1990.0}
	c.Derived(d, "Alemanha")
	if d["first_pressing"] != false || d["edition"] != "Importado" {
		t.Fatalf("%#v", d)
	}
	d = map[string]any{"release_year": 1974.0}
	c.Derived(d, "")
	if _, ok := d["first_pressing"]; ok {
		t.Fatalf("%#v", d)
	}
}
