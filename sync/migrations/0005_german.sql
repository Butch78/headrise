-- How well you know each exercise, and when to ask again. Your own words are asked by their id.
CREATE TABLE learned (card TEXT PRIMARY KEY, box INTEGER NOT NULL, due TEXT NOT NULL);
CREATE TABLE words (id TEXT PRIMARY KEY, at INTEGER NOT NULL, de TEXT NOT NULL, en TEXT NOT NULL);
CREATE UNIQUE INDEX words_de ON words (de);
CREATE TABLE german_days (day TEXT PRIMARY KEY, answers INTEGER NOT NULL);
CREATE TABLE homework (id TEXT PRIMARY KEY, what TEXT NOT NULL, due TEXT NOT NULL, done TEXT);
