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
-- One row per finished stretch. Stays on this device.
CREATE TABLE IF NOT EXISTS stretches (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  visit TEXT NOT NULL,          -- the same for every stretch of one break
  at INTEGER NOT NULL,
  stretch TEXT NOT NULL,
  confirmed INTEGER,            -- 1 the camera saw it, 0 it should have but did not, NULL not judged
  uneven REAL,                  -- difference between your two sides
  wobble REAL                   -- movement while holding still
);
CREATE INDEX IF NOT EXISTS stretches_at ON stretches (at);
-- Visits to the gym. Shared with your other devices if you set up syncing.
CREATE TABLE IF NOT EXISTS gym (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL,
  at INTEGER NOT NULL,
  source TEXT NOT NULL,         -- plan, own or calendar
  workout TEXT,                 -- which day of the programme
  reps INTEGER,                 -- repeats in the set that decides
  event TEXT UNIQUE             -- the calendar event, by its id only
);
-- Training maxes in kg. The newest one of a lift counts.
CREATE TABLE IF NOT EXISTS lifts (at INTEGER NOT NULL, lift TEXT NOT NULL, max REAL NOT NULL);
CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
-- For putting the records of several devices together: when a gym choice was made, and the time of
-- each session that was taken back.
CREATE TABLE IF NOT EXISTS changed (name TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS undone (at INTEGER PRIMARY KEY);
-- How each day of eating went, from the app in the browser: grams of protein, and the goal if there was
-- one. What you ate is not here.
CREATE TABLE IF NOT EXISTS food_days (day TEXT PRIMARY KEY, protein REAL NOT NULL, goal INTEGER);
-- How your days went, from your watch, if you connected it.
CREATE TABLE IF NOT EXISTS health (
  day TEXT PRIMARY KEY,
  steps INTEGER,
  goal INTEGER,                 -- steps to aim for
  walks INTEGER NOT NULL,       -- walks and hikes that you recorded
  active INTEGER,               -- minutes, where hard ones count twice
  resting INTEGER,              -- beats a minute
  stress INTEGER,               -- 0 to 100, the average
  battery INTEGER,              -- Garmin's Body Battery, 0 to 100: the latest, and the most that day
  charged INTEGER
);
-- German, from the app in the browser: the days you did some, and homework still to do.
DROP TABLE IF EXISTS german_days;
CREATE TABLE IF NOT EXISTS german (day TEXT PRIMARY KEY, done INTEGER NOT NULL, homework INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS homework (what TEXT NOT NULL, due TEXT NOT NULL);
-- Reading, from the app in the browser: pages on the night that began on this day, and books finished.
CREATE TABLE IF NOT EXISTS reading (day TEXT PRIMARY KEY, pages INTEGER NOT NULL, finished INTEGER NOT NULL);
-- What your calendar plans for the coming week, only while the background shows it. In minutes since
-- 1970, in local time. Stays on this device.
CREATE TABLE IF NOT EXISTS agenda (start INTEGER NOT NULL, ends INTEGER NOT NULL, whole INTEGER NOT NULL, title TEXT NOT NULL);
-- The German breaks: how well you know each question, the day it comes back, and every answer you gave.
-- Stays on this device.
CREATE TABLE IF NOT EXISTS learned (card TEXT PRIMARY KEY, box INTEGER NOT NULL, due INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS answers (at INTEGER NOT NULL, card TEXT NOT NULL, right INTEGER NOT NULL);
