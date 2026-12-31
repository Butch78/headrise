-- Browsers that take notifications. One that is signed out gets none.
CREATE TABLE push_devices (
  endpoint TEXT PRIMARY KEY,    -- where its push service takes messages for it
  p256dh TEXT NOT NULL,         -- its public key, so that only it can read them
  auth TEXT NOT NULL,
  visitor TEXT NOT NULL,        -- the digest of its cookie, as in visitors
  since INTEGER NOT NULL
);
CREATE INDEX push_devices_visitor ON push_devices (visitor);
-- What was dealt with on which day, so that nothing is said twice.
CREATE TABLE nudged (day TEXT NOT NULL, what TEXT NOT NULL, PRIMARY KEY (day, what));
