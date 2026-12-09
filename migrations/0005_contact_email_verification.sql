-- Only keyed fingerprints and opaque identifiers are retained; no email or code is stored.
CREATE TABLE contact_email_code_events (
  event_id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_contact_email_code_events_email ON contact_email_code_events (email_hash, sent_at);
CREATE INDEX idx_contact_email_code_events_ip ON contact_email_code_events (ip_hash, sent_at);
CREATE INDEX idx_contact_email_code_events_expiry ON contact_email_code_events (expires_at);

CREATE TABLE contact_email_challenges (
  submission_id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL,
  code_hash TEXT,
  proof_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  proof_expires_at INTEGER
);
CREATE INDEX idx_contact_email_challenges_expiry ON contact_email_challenges (expires_at, proof_expires_at);
