CREATE TABLE checks (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  at INTEGER NOT NULL,
  state TEXT NOT NULL,
  why TEXT NOT NULL
);
CREATE INDEX checks_at ON checks (at);
