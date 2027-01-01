-- The steps of the morning that are noted nowhere else. The exercises stay in mornings, and weight, water and German
-- where they always were.
CREATE TABLE morning_steps (
  day TEXT NOT NULL,
  step TEXT NOT NULL,
  PRIMARY KEY (day, step)
);
