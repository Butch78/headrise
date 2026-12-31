-- What you drank, in ml. A day is the date where you were.
CREATE TABLE drinks (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  at INTEGER NOT NULL,
  ml INTEGER NOT NULL
);
CREATE INDEX drinks_day ON drinks (day);
-- What you noted on your watch or in Garmin Connect: one number for the whole day.
CREATE TABLE watch_water (day TEXT PRIMARY KEY, ml INTEGER NOT NULL);
