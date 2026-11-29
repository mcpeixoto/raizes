-- One-time family invitations. Kept byte-identical to MIGRATIONS[2].sql in ../migrations.ts
-- (a test enforces this). Only the sha256 of the link token is stored; owners are never invited.

CREATE TABLE invite (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  email TEXT COLLATE NOCASE,
  name TEXT,
  role TEXT NOT NULL CHECK (role IN ('editor','viewer')),
  created_by TEXT REFERENCES app_user(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_by TEXT REFERENCES app_user(id) ON DELETE SET NULL
);
CREATE INDEX idx_invite_created ON invite(created_at);
