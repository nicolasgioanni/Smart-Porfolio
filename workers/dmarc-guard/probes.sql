-- EVIDENCE_DB only. No recipient, content, raw provider ID or challenge token.
CREATE TABLE IF NOT EXISTS guard_probes (
  slot INTEGER PRIMARY KEY,
  challenge TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK(kind IN ('verification','receipt','owner')),
  created INTEGER NOT NULL,
  received INTEGER,
  send_id TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS guard_probes_window ON guard_probes(created);
