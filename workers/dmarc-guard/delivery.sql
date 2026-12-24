-- Private evidence only; ids are SHA-256 hex digests, never provider IDs or addresses.
CREATE TABLE IF NOT EXISTS guard_sends (
  id TEXT PRIMARY KEY CHECK (length(id)=64 AND id NOT GLOB '*[^0-9a-f]*'),
  kind TEXT NOT NULL CHECK (kind IN ('verification','receipt','owner')),
  sent_at INTEGER NOT NULL CHECK (sent_at > 0),
  probe INTEGER NOT NULL CHECK (probe IN (0,1))
);
CREATE TABLE IF NOT EXISTS guard_delivery_events (
  event_id TEXT PRIMARY KEY CHECK (length(event_id)=64),
  send_id TEXT NOT NULL REFERENCES guard_sends(id) ON DELETE CASCADE,
  event_at INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('delivered','bounce','dmarc'))
);
CREATE INDEX IF NOT EXISTS guard_delivery_send ON guard_delivery_events(send_id, outcome, event_at);
CREATE INDEX IF NOT EXISTS guard_sends_time ON guard_sends(sent_at);
