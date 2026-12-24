-- How your days went, from your watch. A day is the date where you were.
CREATE TABLE health (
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
