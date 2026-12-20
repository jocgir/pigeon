-- Fixed-window counters against abuse (e.g. exchanges created from one IP), as in Potluck.
-- Its own name: the database can be shared with Potluck, which has its own `throttle` table.
CREATE TABLE IF NOT EXISTS pigeon_throttle (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  start INTEGER NOT NULL
);
