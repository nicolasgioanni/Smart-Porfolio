-- EVIDENCE_DB only. These messages have no role in promotion or rollback.
-- One claimed attempt per kind per UTC day, including uncertain sends.
CREATE TABLE IF NOT EXISTS external_mail (
  kind TEXT NOT NULL CHECK (kind IN ('probe','alert')),
  day INTEGER NOT NULL CHECK (day >= 0),
  sent_at INTEGER NOT NULL CHECK (sent_at > 0 AND sent_at / 86400000 = day),
  send_id TEXT UNIQUE CHECK (length(send_id) = 64 AND send_id NOT GLOB '*[^0-9a-f]*'),
  delivered_at INTEGER CHECK (delivered_at IS NULL OR (delivered_at > 0 AND send_id IS NOT NULL)),
  failed_at INTEGER CHECK (failed_at > 0),
  PRIMARY KEY (kind, day)
);
