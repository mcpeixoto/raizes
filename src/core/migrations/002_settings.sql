-- Instance settings (home person, tree name). Kept byte-identical to MIGRATIONS[1].sql in ../migrations.ts
-- (a test enforces this).

CREATE TABLE app_setting (
  key TEXT PRIMARY KEY,
  value TEXT
);
