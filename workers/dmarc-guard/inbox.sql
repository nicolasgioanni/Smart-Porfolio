-- Dedicated INBOX_DB only. Untrusted counts never qualify a policy change.
CREATE TABLE IF NOT EXISTS inbox_reports (
  digest TEXT PRIMARY KEY CHECK (length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
  domain TEXT NOT NULL CHECK (domain IN ('nicolasmgioanni.dev','lab.nicolasmgioanni.dev','notify.lab.nicolasmgioanni.dev')),
  received_at INTEGER NOT NULL CHECK (received_at>0),
  messages INTEGER NOT NULL CHECK (messages BETWEEN 1 AND 1000000),
  failures INTEGER NOT NULL CHECK (failures BETWEEN 0 AND messages)
);
CREATE INDEX IF NOT EXISTS inbox_recent ON inbox_reports(received_at);

-- Inclusive Unix seconds from the report. Existing reports have unknown
-- windows. Their receipt times are milliseconds and cannot supply these dates.
CREATE TABLE IF NOT EXISTS inbox_windows (
  digest TEXT NOT NULL PRIMARY KEY REFERENCES inbox_reports(digest) ON DELETE CASCADE,
  begin_utc INTEGER NOT NULL CHECK (typeof(begin_utc)='integer' AND begin_utc BETWEEN 1000000000 AND 9999999999),
  end_utc INTEGER NOT NULL CHECK (typeof(end_utc)='integer' AND end_utc BETWEEN begin_utc AND 9999999999),
  CHECK (end_utc - begin_utc <= 604800)
);
