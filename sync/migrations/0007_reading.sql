-- The books you read, one at a time, and how many pages each night. A night belongs to the date it began on.
CREATE TABLE books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  pages INTEGER NOT NULL,
  before INTEGER NOT NULL,      -- pages you had read before you noted any here
  started TEXT NOT NULL,
  ended TEXT,                   -- the day you finished it, or stopped
  finished INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE nights (
  day TEXT NOT NULL,
  book TEXT NOT NULL,
  pages INTEGER NOT NULL,
  PRIMARY KEY (day, book)
);
