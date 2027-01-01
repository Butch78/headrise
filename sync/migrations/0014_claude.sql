-- What lets Claude read from outside. Only digests, as for browsers. One row is a code, good once for a few minutes, or
-- one of the two keys that Claude got for it: 'access' for an hour, and 'refresh' to get the next pair.
CREATE TABLE claude_keys (
  digest TEXT PRIMARY KEY,
  kind TEXT NOT NULL,           -- 'code', 'access' or 'refresh'
  until INTEGER NOT NULL,
  challenge TEXT                -- for a code: what Claude has to know the answer to
);
