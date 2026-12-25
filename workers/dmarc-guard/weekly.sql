-- One private reporting snapshot. No provider records, DNS values or credentials.
CREATE TABLE IF NOT EXISTS guard_weekly (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  period_end INTEGER NOT NULL,
  observed_at INTEGER NOT NULL,
  source_at INTEGER NOT NULL CHECK (source_at BETWEEN period_end AND observed_at),
  policy TEXT NOT NULL CHECK (policy IN ('none','quarantine','reject')),
  status TEXT NOT NULL CHECK (status IN ('insufficient','investigate','review')),
  clean_weeks INTEGER NOT NULL CHECK (
    (status='insufficient' AND clean_weeks IN (0,1)) OR
    (status='investigate' AND clean_weeks=0) OR (status='review' AND clean_weeks=2)
  )
);
