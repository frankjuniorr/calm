-- Schema as of the last release before versioned migrations. IF NOT EXISTS lets existing databases adopt it.
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  collection TEXT NOT NULL,
  title TEXT NOT NULL,
  purchase_date TEXT,
  price REAL,
  store TEXT,
  notes TEXT,
  image_url TEXT,
  image_path TEXT,
  attributes TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_items_collection ON items(collection, title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_items_purchase ON items(collection, purchase_date);
CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '', instagram TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'loja', owner TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS labels (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, country TEXT NOT NULL DEFAULT '', image_path TEXT NOT NULL DEFAULT '', discogs_id INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS authors (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, country TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS artists (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, country TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS options (
  collection TEXT NOT NULL, field TEXT NOT NULL, value TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY (collection, field, value)
);
CREATE TABLE IF NOT EXISTS spotify_links (
  item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  album_id TEXT NOT NULL DEFAULT '',
  manual INTEGER NOT NULL DEFAULT 0,
  query TEXT NOT NULL DEFAULT '',
  rejected TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL
);
