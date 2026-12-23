CREATE TABLE daily_views (
  day TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0 CHECK (value >= 0)
) WITHOUT ROWID;

CREATE TABLE event_counts (
  event_key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0 CHECK (value >= 0)
) WITHOUT ROWID;

INSERT INTO event_counts (event_key, value) VALUES ('resume_pdf_click', 0);
