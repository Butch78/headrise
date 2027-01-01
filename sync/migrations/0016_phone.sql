-- What the Android app sends. Its keys: one row is a code, good once for a few minutes, or the key that it got for it.
-- Only digests, as for browsers.
CREATE TABLE phone_keys (
  digest TEXT PRIMARY KEY,
  kind TEXT NOT NULL,           -- 'code' or 'key'
  until INTEGER NOT NULL,
  challenge TEXT                -- for a code: what the phone has to know the answer to
);
-- Minutes in each app, by the name that you see under its icon.
CREATE TABLE app_use (day TEXT NOT NULL, app TEXT NOT NULL, minutes INTEGER NOT NULL, PRIMARY KEY (day, app));
-- A whole day on the phone. Steps and sleep come from the watch, by way of Health Connect. The night is the one that
-- ended on that day.
CREATE TABLE phone_days (
  day TEXT PRIMARY KEY,
  screen INTEGER,               -- minutes
  steps INTEGER,
  sleep INTEGER                 -- minutes
);

-- What is known of a day, from the computer and the phone. Both ask the same watch, and the larger count is the newer one.
CREATE VIEW health_days AS
SELECT health.day AS day,
  CASE WHEN phone_days.steps > coalesce(health.steps, -1) THEN phone_days.steps ELSE health.steps END AS steps,
  goal, walks, active, resting, stress, battery, charged
FROM health LEFT JOIN phone_days ON phone_days.day = health.day
UNION ALL
SELECT day, steps, NULL, 0, NULL, NULL, NULL, NULL, NULL FROM phone_days
WHERE steps IS NOT NULL AND day NOT IN (SELECT day FROM health);

-- What you noted yourself counts before what the watch says.
CREATE VIEW slept AS
SELECT day, minutes FROM sleep
UNION ALL
SELECT day, sleep FROM phone_days WHERE sleep IS NOT NULL AND day NOT IN (SELECT day FROM sleep);
