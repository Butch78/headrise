-- What you ate. A day is the date where you were, as your browser knows it.
CREATE TABLE foods (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  at INTEGER NOT NULL,
  name TEXT NOT NULL,
  protein REAL NOT NULL,        -- grams
  kcal REAL                     -- only if you wanted to note it
);
CREATE INDEX foods_day ON foods (day);
-- The protein goal that a day had, so a new goal does not change the days before it.
CREATE TABLE food_days (day TEXT PRIMARY KEY, goal INTEGER NOT NULL);
CREATE TABLE body (day TEXT PRIMARY KEY, kg REAL NOT NULL);
