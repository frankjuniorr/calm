-- PostgreSQL schema, equivalent to the SQLite one up to migration 0004.
-- Case-insensitive collation under the same name SQLite uses, so queries are shared.
CREATE COLLATION nocase (provider = icu, locale = 'und-u-ks-level2', deterministic = false);

CREATE TABLE items (
  id TEXT COLLATE "C" PRIMARY KEY,
  collection TEXT NOT NULL,
  title TEXT NOT NULL,
  purchase_date TEXT COLLATE "C",
  price DOUBLE PRECISION,
  store TEXT,
  notes TEXT,
  image_url TEXT,
  image_path TEXT,
  attributes TEXT NOT NULL DEFAULT '{}',
  created_at TEXT COLLATE "C" NOT NULL,
  updated_at TEXT COLLATE "C" NOT NULL,
  spine_path TEXT,
  back_path TEXT
);
CREATE INDEX idx_items_collection ON items (collection, title COLLATE nocase);
CREATE INDEX idx_items_purchase ON items (collection, purchase_date);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE stores (
  id TEXT PRIMARY KEY, name TEXT COLLATE nocase NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '', instagram TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'loja',
  owner TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', image_path TEXT NOT NULL DEFAULT '',
  created_at TEXT COLLATE "C" NOT NULL
);
CREATE TABLE labels (
  id TEXT PRIMARY KEY, name TEXT COLLATE nocase NOT NULL UNIQUE, country TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '', discogs_id BIGINT NOT NULL DEFAULT 0, created_at TEXT COLLATE "C" NOT NULL
);
CREATE TABLE authors (
  id TEXT PRIMARY KEY, name TEXT COLLATE nocase NOT NULL UNIQUE, country TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '', created_at TEXT COLLATE "C" NOT NULL
);
CREATE TABLE artists (
  id TEXT PRIMARY KEY, name TEXT COLLATE nocase NOT NULL UNIQUE, country TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '', created_at TEXT COLLATE "C" NOT NULL
);
CREATE TABLE options (
  collection TEXT NOT NULL, field TEXT NOT NULL, value TEXT COLLATE nocase NOT NULL,
  PRIMARY KEY (collection, field, value)
);
CREATE TABLE spotify_links (
  item_id TEXT COLLATE "C" PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  album_id TEXT NOT NULL DEFAULT '',
  manual BOOLEAN NOT NULL DEFAULT FALSE,
  query TEXT NOT NULL DEFAULT '',
  rejected TEXT NOT NULL DEFAULT '',
  checked_at TEXT COLLATE "C" NOT NULL
);
CREATE TABLE boxes (
  id TEXT PRIMARY KEY,
  name TEXT COLLATE nocase NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'box',
  publisher TEXT NOT NULL DEFAULT '',
  year INTEGER NOT NULL DEFAULT 0,
  authors TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  spine_path TEXT NOT NULL DEFAULT '',
  front_path TEXT NOT NULL DEFAULT '',
  back_path TEXT NOT NULL DEFAULT '',
  created_at TEXT COLLATE "C" NOT NULL,
  updated_at TEXT COLLATE "C" NOT NULL
);

-- The SQLite functions the queries use. Paths are always "$.key"; booleans read as '1' / '0'.
CREATE FUNCTION unaccent(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(regexp_replace(normalize(t, NFD), '[̀-ͯ]', '', 'g'))
$$;

CREATE FUNCTION calm_scalar(v JSONB) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE jsonb_typeof(v) WHEN 'boolean' THEN CASE v::text WHEN 'true' THEN '1' ELSE '0' END ELSE v #>> '{}' END
$$;

CREATE FUNCTION json_extract(attrs TEXT, path TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT calm_scalar(attrs::jsonb -> substr(path, 3))
$$;

-- One row per array element, or one for a single value.
CREATE FUNCTION json_each(attrs TEXT, path TEXT) RETURNS TABLE (value TEXT) LANGUAGE sql IMMUTABLE AS $$
  SELECT calm_scalar(e.value)
  FROM (SELECT attrs::jsonb -> substr(path, 3) AS v) x,
       jsonb_array_elements(CASE jsonb_typeof(x.v) WHEN 'array' THEN x.v ELSE jsonb_build_array(x.v) END) e
  WHERE x.v IS NOT NULL
$$;

-- Only the text nodes, which is what the search reads.
CREATE FUNCTION json_tree(attrs TEXT) RETURNS TABLE (type TEXT, value TEXT) LANGUAGE sql IMMUTABLE AS $$
  SELECT 'text', v #>> '{}' FROM jsonb_path_query(attrs::jsonb, 'strict $.**') v WHERE jsonb_typeof(v) = 'string'
$$;
