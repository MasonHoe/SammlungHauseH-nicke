-- Idempotent: läuft bei jedem Start.

CREATE TABLE IF NOT EXISTS settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

-- Kategorie mit frei definierbaren Feldern:
-- fields = [{ key, label, type: text|number|select|check, options?: [], main?: true }]
-- main markiert das Feld, das als Untertitel und zum Gruppieren dient (z. B. Künstler).
CREATE TABLE IF NOT EXISTS categories (
  id          serial PRIMARY KEY,
  slug        text NOT NULL UNIQUE,
  name        text NOT NULL,
  icon        text NOT NULL DEFAULT 'box',
  title_label text NOT NULL DEFAULT 'Titel',
  fields      jsonb NOT NULL DEFAULT '[]',
  sort        int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS items (
  id          serial PRIMARY KEY,
  category_id int NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  title       text NOT NULL,
  data        jsonb NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'owned' CHECK (status IN ('owned', 'wish')),
  qty         int NOT NULL DEFAULT 1,
  note        text NOT NULL DEFAULT '',
  photo_v     int NOT NULL DEFAULT 0, -- 0 = kein Foto; zählt bei jeder Änderung hoch (Cache)
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS items_category_idx ON items (category_id);

CREATE TABLE IF NOT EXISTS photos (
  item_id int PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  thumb   bytea NOT NULL,
  image   bytea NOT NULL,
  mime    text NOT NULL DEFAULT 'image/jpeg'
);

-- v0.2: Barcode je Eintrag, Online-Vorschläge je Kategorie ('' = keine, music, boardgame)
ALTER TABLE items ADD COLUMN IF NOT EXISTS barcode text NOT NULL DEFAULT '';
ALTER TABLE categories ADD COLUMN IF NOT EXISTS lookup text;
UPDATE categories SET lookup = CASE slug
    WHEN 'platten' THEN 'music' WHEN 'brettspiele' THEN 'boardgame' WHEN 'exit-spiele' THEN 'boardgame' ELSE '' END
  WHERE lookup IS NULL;
