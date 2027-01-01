-- From when to when you were at a gym, in milliseconds. The phone notices it, and keeps to itself which gym and where.
CREATE TABLE visits (id TEXT PRIMARY KEY, arrived INTEGER NOT NULL, "left" INTEGER NOT NULL);
