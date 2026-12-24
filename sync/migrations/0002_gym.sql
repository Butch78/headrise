-- The same tables as on the devices, so both sides put their records together the same way.
CREATE TABLE gym (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  at INTEGER NOT NULL,
  source TEXT NOT NULL,
  workout TEXT,
  reps INTEGER,
  event TEXT UNIQUE
);
CREATE INDEX gym_at ON gym (at);
CREATE TABLE lifts (at INTEGER NOT NULL, lift TEXT NOT NULL, max REAL NOT NULL);
CREATE TABLE settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE changed (name TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE undone (at INTEGER PRIMARY KEY);
-- Who may open the app. Only digests are kept: nobody can sign in with what is in here.
CREATE TABLE codes (digest TEXT PRIMARY KEY, until INTEGER NOT NULL);
CREATE TABLE visitors (digest TEXT PRIMARY KEY, until INTEGER NOT NULL);
