-- Private, ephemeral observations for a single owned stage. Never store DNS data.
CREATE TABLE IF NOT EXISTS guard_sender_samples (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  policy TEXT NOT NULL CHECK (policy IN ('quarantine','reject')),
  modified_at INTEGER NOT NULL,
  record_digest TEXT NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  confirmed_at INTEGER
);
