-- Whether you let Claude add entries too. Keys from before could only read.
ALTER TABLE claude_keys ADD COLUMN adds INTEGER NOT NULL DEFAULT 0;
-- What Claude added, so that it is marked in the app, and so that Claude can take back that and nothing else. It is
-- still Claude's as long as the entry holds what Claude put there. Noted again by you, it is yours.
CREATE TABLE claude_notes (
  id TEXT PRIMARY KEY,          -- for food and water also the id of the entry
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,           -- 'food', 'water', 'weight', 'sleep' or 'reading'
  day TEXT NOT NULL,
  value REAL,                   -- the kg, minutes or pages
  book TEXT                     -- for reading
);
CREATE INDEX claude_notes_day ON claude_notes (kind, day);
