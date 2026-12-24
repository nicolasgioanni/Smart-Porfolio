-- Private D1 only. Provision and write evidence exclusively through trusted channels.
CREATE TABLE IF NOT EXISTS guard_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  policy TEXT NOT NULL CHECK (policy IN ('none','quarantine','reject')),
  modified_at INTEGER NOT NULL,
  record_digest TEXT NOT NULL,
  previous_policy TEXT,
  owned INTEGER NOT NULL CHECK (owned IN (0,1)),
  phase TEXT NOT NULL CHECK (phase IN ('ready','claimed','locked'))
);
CREATE TABLE IF NOT EXISTS guard_receipts (
  record_modified_at INTEGER NOT NULL,
  policy TEXT NOT NULL CHECK (policy IN ('none','quarantine','reject')),
  week_start INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('verification','receipt','owner')),
  verified_at INTEGER NOT NULL,
  PRIMARY KEY (record_modified_at, policy, week_start, kind)
);
-- A trusted operator independently confirms a real delivery disruption; reports
-- alone must never populate this table. Open incidents require manual closure.
CREATE TABLE IF NOT EXISTS guard_incidents (
  id TEXT PRIMARY KEY NOT NULL,
  policy TEXT NOT NULL CHECK (policy IN ('none','quarantine','reject')),
  record_modified_at INTEGER NOT NULL,
  confirmed_at INTEGER NOT NULL,
  confirmation TEXT NOT NULL CHECK (confirmation IN ('operator_confirmed_delivery_disruption','confirmed_sender_auth_loss')),
  open INTEGER NOT NULL CHECK (open IN (0,1))
);
-- Exact prior bytes of the one public DNS record, never a credential.
CREATE TABLE IF NOT EXISTS guard_before (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  before_content TEXT NOT NULL CHECK(length(before_content) BETWEEN 1 AND 2048)
);
