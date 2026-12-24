-- Private, bounded sanitized evidence; never store provider reports or identifiers.
CREATE TABLE IF NOT EXISTS guard_report_history (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  data TEXT NOT NULL CHECK (length(data) <= 262144),
  lease TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0
);
