package collections

// Derived applies the business rules of a collection to already coerced data.
// labelCountry is the country of the item's label as known by the registry ("" if unknown).
func (c *Collection) Derived(data map[string]any, labelCountry string) {
	if c.Key != "vinyl" {
		return
	}
	ry, ok1 := data["release_year"].(float64)
	py, ok2 := data["pressing_year"].(float64)
	if ok1 && ok2 {
		data["first_pressing"] = ry == py
	} else {
		delete(data, "first_pressing")
	}
	if labelCountry != "" {
		data["label_country"] = labelCountry
	}
	if lc, _ := data["label_country"].(string); lc != "" {
		if Normalize(lc) == Normalize("Brasil") {
			data["edition"] = "Nacional"
		} else {
			data["edition"] = "Importado"
		}
	} else {
		delete(data, "edition")
	}
}
