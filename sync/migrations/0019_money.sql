-- What you plan to do with your money. Only totals: no payments, no account numbers, no shops.
CREATE TABLE pay (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  amount INTEGER NOT NULL       -- what you usually get in a month
);
CREATE TABLE pots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,           -- living, travel or saving
  monthly INTEGER NOT NULL,
  target INTEGER,               -- only for saving
  until TEXT,                   -- the month to get there by, such as 2027-06
  before INTEGER NOT NULL       -- what was in it when you made it
);
CREATE TABLE put_aside (
  pot TEXT NOT NULL,
  month TEXT NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (pot, month)
);
CREATE TABLE bills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  amount REAL NOT NULL,
  due TEXT NOT NULL,
  paid TEXT
);
-- One row for each kind of spending, bank and month. The browser adds them up and sends nothing else.
CREATE TABLE spending (
  month TEXT NOT NULL,
  bank TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (month, bank, kind)
);
