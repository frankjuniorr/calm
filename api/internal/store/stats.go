package store

import (
	"calm/api/internal/media"
	"context"
	"fmt"
	"sort"
	"strconv"
	"time"

	"calm/api/internal/collections"
)

type Point struct {
	Label string  `json:"label"`
	Count int     `json:"count"`
	Value float64 `json:"value,omitempty"` // sum of prices, when relevant
}

type Breakdown struct {
	Key   string  `json:"key"`
	Label string  `json:"label"`
	Kind  string  `json:"kind"`
	Data  []Point `json:"data"`
}

type PricedItem struct {
	ID    string  `json:"id"`
	Title string  `json:"title"`
	Price float64 `json:"price"`
	Date  string  `json:"date,omitempty"`
	Image string  `json:"image,omitempty"` // thumbnail URL (server copy, else remote link)
}

type Stats struct {
	Total         int          `json:"total"`
	Priced        int          `json:"priced"`
	Pending       int          `json:"pending"`
	Gifts         int          `json:"gifts"`
	Spent         float64      `json:"spent"`
	Average       float64      `json:"average"`
	Cheapest      []PricedItem `json:"cheapest"`
	MostExpense   []PricedItem `json:"most_expensive"`
	SpendByYear   []Point      `json:"spend_by_year"`
	AddedByMon    []Point      `json:"added_by_month"`
	ByStore       []Point      `json:"by_store"`
	Oldest        []PricedItem `json:"oldest"`
	Newest        []PricedItem `json:"newest"`
	PendingItems  []PricedItem `json:"pending_items"`
	GiftItems     []PricedItem `json:"gift_items"`
	FirstPurchase string       `json:"first_purchase"`
	LastPurchase  string       `json:"last_purchase"`
	Breakdowns    []Breakdown  `json:"breakdowns"`
}

func (s *Store) points(ctx context.Context, q string, args ...any) ([]Point, error) {
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Point{}
	for rows.Next() {
		var (
			label any
			p     Point
		)
		if err := rows.Scan(&label, &p.Count, &p.Value); err != nil {
			return nil, err
		}
		p.Label = fmt.Sprint(label)
		out = append(out, p)
	}
	return out, rows.Err()
}

// refs lists a few items (with thumbnail) that match a WHERE clause.
func (s *Store) refs(ctx context.Context, c *collections.Collection, where, order string, limit int) ([]PricedItem, error) {
	rows, err := s.db.QueryContext(ctx, fmt.Sprintf(`SELECT id, title, COALESCE(price,0), COALESCE(purchase_date,''), COALESCE(image_path,''), COALESCE(image_url,''), updated_at
		FROM items WHERE collection=? AND %s ORDER BY %s LIMIT %d`, where, order, limit), c.Key)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PricedItem{}
	for rows.Next() {
		var p PricedItem
		var path, url, updated string
		if err := rows.Scan(&p.ID, &p.Title, &p.Price, &p.Date, &path, &url, &updated); err != nil {
			return nil, err
		}
		if path != "" {
			p.Image = "/media/" + media.Thumb(path) + "?v=" + version(updated)
		} else {
			p.Image = url
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) pricedItems(ctx context.Context, c *collections.Collection, order string) ([]PricedItem, error) {
	return s.refs(ctx, c, "price IS NOT NULL AND price > 0", "price "+order+", title", 5)
}

func (s *Store) Stats(ctx context.Context, c *collections.Collection) (*Stats, error) {
	st := &Stats{Breakdowns: []Breakdown{}}
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*), COUNT(CASE WHEN price > 0 THEN 1 END), COALESCE(SUM(price),0),
		COUNT(CASE WHEN purchase_date IS NULL OR purchase_date = '' THEN 1 END), COUNT(CASE WHEN price = 0 THEN 1 END)
		FROM items WHERE collection=?`, c.Key).Scan(&st.Total, &st.Priced, &st.Spent, &st.Pending, &st.Gifts)
	if err != nil {
		return nil, err
	}
	if st.Priced > 0 {
		st.Average = st.Spent / float64(st.Priced)
	}
	if st.Cheapest, err = s.pricedItems(ctx, c, "ASC"); err != nil {
		return nil, err
	}
	if st.MostExpense, err = s.pricedItems(ctx, c, "DESC"); err != nil {
		return nil, err
	}
	if st.SpendByYear, err = s.points(ctx, `SELECT substr(purchase_date,1,4), COUNT(*), COALESCE(SUM(price),0) FROM items
		WHERE collection=? AND purchase_date IS NOT NULL GROUP BY 1 ORDER BY 1`, c.Key); err != nil {
		return nil, err
	}
	if st.AddedByMon, err = s.points(ctx, `SELECT substr(purchase_date,1,7), COUNT(*), COALESCE(SUM(price),0) FROM items
		WHERE collection=? AND purchase_date IS NOT NULL GROUP BY 1 ORDER BY 1`, c.Key); err != nil {
		return nil, err
	}
	if st.ByStore, err = s.points(ctx, `SELECT store, COUNT(*), COALESCE(SUM(price),0) FROM items
		WHERE collection=? AND store IS NOT NULL AND store != '' GROUP BY 1 ORDER BY 3 DESC, 2 DESC LIMIT 15`, c.Key); err != nil {
		return nil, err
	}

	for _, fl := range c.Fields {
		for _, kind := range fl.Stats {
			var from string
			if collections.IsCore(fl.Key) {
				from = fmt.Sprintf("FROM (SELECT %s AS value FROM items WHERE collection=? AND %s IS NOT NULL AND %s != '')", fl.Key, fl.Key, fl.Key)
			} else {
				from = fmt.Sprintf("FROM items, json_each(items.attributes, '$.%s') WHERE collection=?", fl.Key) // key from schema
			}
			var q string
			switch kind {
			case collections.StatTop:
				q = "SELECT value, COUNT(*), 0 " + from + " GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10"
			case collections.StatPie:
				q = "SELECT value, COUNT(*), 0 " + from + " GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5"
			case collections.StatYear:
				q = "SELECT value, COUNT(*), 0 " + from + " GROUP BY 1 ORDER BY 2 DESC, 1 DESC LIMIT 10"
			case collections.StatDecade:
				q = "SELECT (CAST(CAST(value AS REAL) AS INTEGER)/10)*10, COUNT(*), 0 " + from + " GROUP BY 1 ORDER BY 1"
			case collections.StatBool:
				q = "SELECT value, COUNT(*), 0 " + from + " GROUP BY 1 ORDER BY 1 DESC"
			}
			pts, err := s.points(ctx, q, c.Key)
			if err != nil {
				return nil, err
			}
			switch kind {
			case collections.StatBool:
				for i := range pts {
					if pts[i].Label == "1" {
						pts[i].Label = "Sim"
					} else {
						pts[i].Label = "Não"
					}
				}
			case collections.StatDecade:
				for i := range pts {
					pts[i].Label += "s"
				}
			case collections.StatYear: // chronological order reads better than by count
				sort.Slice(pts, func(i, j int) bool { return pts[i].Label < pts[j].Label })
			}
			if len(pts) == 0 {
				continue
			}
			title := fl.Label
			switch kind {
			case collections.StatTop, collections.StatYear:
				title = "Top 10 · " + fl.Label
			case collections.StatPie:
				title = "Top 5 · " + fl.Label
			case collections.StatDecade:
				title = fl.Label + " (década)"
			}
			st.Breakdowns = append(st.Breakdowns, Breakdown{Key: fl.Key + ":" + kind, Label: title, Kind: kind, Data: pts})
		}
	}
	_ = s.db.QueryRowContext(ctx, "SELECT COALESCE(MIN(purchase_date),''), COALESCE(MAX(purchase_date),'') FROM items WHERE collection=? AND purchase_date IS NOT NULL", c.Key).Scan(&st.FirstPurchase, &st.LastPurchase)
	has := "purchase_date IS NOT NULL AND purchase_date != ''"
	st.Oldest, _ = s.refs(ctx, c, has, "purchase_date ASC, created_at ASC", 1)
	st.Newest, _ = s.refs(ctx, c, has, "purchase_date DESC, created_at DESC", 1)
	st.PendingItems, _ = s.refs(ctx, c, "(purchase_date IS NULL OR purchase_date = '')", "created_at DESC", 3)
	st.GiftItems, _ = s.refs(ctx, c, "price = 0", "created_at DESC", 3)
	return st, nil
}

// version turns updated_at into the cache-busting value used in picture URLs (same as the item JSON).
func version(updatedAt string) string {
	t, err := time.Parse(time.RFC3339Nano, updatedAt)
	if err != nil {
		return "0"
	}
	return strconv.FormatInt(t.Unix(), 10)
}
