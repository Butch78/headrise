-- What you and the assistant said, what it noted about you, and what each answer cost.
CREATE TABLE chat (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  who TEXT NOT NULL,            -- 'you' or 'claude'
  words TEXT NOT NULL
);
CREATE INDEX chat_at ON chat (at);
CREATE TABLE chat_memory (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  fact TEXT NOT NULL UNIQUE
);
-- One row for each request to the model, in millionths of a dollar. The most it can cost is written before it
-- is sent, and what it did cost afterwards, so that requests at the same moment cannot pass the limit together.
CREATE TABLE chat_costs (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,          -- such as 2026-12, in UTC
  micros INTEGER NOT NULL
);
CREATE INDEX chat_costs_month ON chat_costs (month);
