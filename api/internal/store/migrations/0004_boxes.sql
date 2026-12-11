-- Boxes group books. A book points to its box by name (attributes.box, with box_position), like
-- the other registries; the box keeps what belongs to the object itself.
CREATE TABLE boxes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL DEFAULT 'box',
  publisher TEXT NOT NULL DEFAULT '',
  year INTEGER NOT NULL DEFAULT 0,
  authors TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  spine_path TEXT NOT NULL DEFAULT '',
  front_path TEXT NOT NULL DEFAULT '',
  back_path TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Photo of the back cover of a book.
ALTER TABLE items ADD COLUMN back_path TEXT;
