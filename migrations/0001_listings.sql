CREATE TABLE listings (
  id             TEXT PRIMARY KEY,
  origin         TEXT NOT NULL,   -- host of the server the listing was published on
  edit_code_hash TEXT NOT NULL,   -- SHA-256, hex
  kind           TEXT NOT NULL CHECK (kind IN ('offer', 'request')),
  category       TEXT NOT NULL,
  country        TEXT NOT NULL,
  city           TEXT NOT NULL,
  area           TEXT,
  title          TEXT NOT NULL,
  description    TEXT,
  language       TEXT,
  price_amount   REAL,
  currency       TEXT,
  price_unit     TEXT NOT NULL,
  date_from      TEXT,            -- YYYY-MM-DD, NULL = any time
  date_to        TEXT,            -- YYYY-MM-DD, NULL = open-ended
  capacity       INTEGER,
  features       TEXT NOT NULL DEFAULT '[]',  -- JSON array
  contact_type   TEXT NOT NULL,
  contact_value  TEXT NOT NULL,
  created_at     TEXT NOT NULL,   -- ISO 8601 UTC
  expires_at     TEXT NOT NULL    -- ISO 8601 UTC
);

CREATE INDEX listings_search ON listings (country, city, kind, expires_at);
CREATE INDEX listings_expiry ON listings (expires_at);
