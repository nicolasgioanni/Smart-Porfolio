-- Private GUARD_DB. Independent of the untrusted input Workers.
CREATE TABLE IF NOT EXISTS guard_status (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  observed_at INTEGER NOT NULL,
  summary TEXT NOT NULL CHECK (length(summary)<=2048)
);
CREATE TABLE IF NOT EXISTS guard_changes (
  modified_at INTEGER PRIMARY KEY,
  recorded_at INTEGER NOT NULL,
  event TEXT NOT NULL CHECK(event IN ('promoted','rollback')),
  policy TEXT NOT NULL CHECK(policy IN ('none','quarantine','reject'))
);
