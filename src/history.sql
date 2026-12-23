PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS device (name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checks (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  at INTEGER NOT NULL,          -- milliseconds since 1970, UTC
  state TEXT NOT NULL,          -- good, checking, slipped, away or no-camera
  why TEXT NOT NULL,
  eye_y REAL, neck REAL, head REAL, width REAL, tilt REAL, offset REAL,
  sent INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS checks_at ON checks (at);
CREATE INDEX IF NOT EXISTS checks_unsent ON checks (at) WHERE sent = 0;
-- What each check was compared with, from its time on. Only means something for this camera.
CREATE TABLE IF NOT EXISTS postures (
  at INTEGER NOT NULL,
  eye_y REAL, neck REAL, head REAL, width REAL, tilt REAL, offset REAL
);
