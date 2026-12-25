-- Dedicated INBOX_DB only. Untrusted counts never qualify a policy change.
CREATE TABLE IF NOT EXISTS inbox_reports (
  digest TEXT PRIMARY KEY CHECK (length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
  domain TEXT NOT NULL CHECK (domain IN ('nicolasmgioanni.dev','lab.nicolasmgioanni.dev','notify.lab.nicolasmgioanni.dev')),
  received_at INTEGER NOT NULL CHECK (received_at>0),
  messages INTEGER NOT NULL CHECK (messages BETWEEN 1 AND 1000000),
  failures INTEGER NOT NULL CHECK (failures BETWEEN 0 AND messages)
);
CREATE INDEX IF NOT EXISTS inbox_recent ON inbox_reports(received_at);
