-- The app only prompts you to do German. Learning happens elsewhere.
CREATE TABLE german_done (day TEXT PRIMARY KEY);
INSERT INTO german_done SELECT day FROM german_days WHERE answers >= 10;
DROP TABLE german_days;
DROP TABLE learned;
DROP TABLE words;
