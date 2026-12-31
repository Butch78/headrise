-- The people you want to stay in touch with. Other devices learn nothing of them.
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  about TEXT NOT NULL,          -- how you met, their family, what they like
  birthday TEXT,                -- month and day, such as 04-23
  born INTEGER,                 -- the year, if you know it
  every INTEGER,                -- days until it is time again. NULL for no reminder
  since TEXT NOT NULL           -- the day you added them, to count from until you were in touch
);
CREATE TABLE contacts (
  id TEXT PRIMARY KEY,
  person TEXT NOT NULL,
  day TEXT NOT NULL,
  note TEXT NOT NULL
);
CREATE INDEX contacts_person ON contacts (person, day);
