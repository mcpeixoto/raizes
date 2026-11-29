// Embedded SQL migrations, so the compiled build needs no asset copying.
// MIGRATIONS[i].sql must stay byte-identical to migrations/<name>.sql (enforced by db.test.ts).

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: "001_init",
    sql: `-- Raízes initial schema. Kept byte-identical to MIGRATIONS[0].sql in ../migrations.ts
-- (a test enforces this).

CREATE TABLE person (
  id TEXT PRIMARY KEY,
  given_names TEXT,
  surname TEXT,
  birth_surname TEXT,
  nickname TEXT,
  sex TEXT NOT NULL DEFAULT 'U' CHECK (sex IN ('M','F','U')),
  birth_date TEXT,
  birth_date_sort INTEGER,
  birth_place TEXT,
  death_date TEXT,
  death_date_sort INTEGER,
  death_place TEXT,
  is_living INTEGER CHECK (is_living IN (0,1)),
  occupation TEXT,
  bio TEXT,
  external_ids TEXT NOT NULL DEFAULT '{}',
  primary_media_id TEXT REFERENCES media(id) ON DELETE SET NULL,
  name_norm TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_person_surname ON person(surname, given_names);
CREATE INDEX idx_person_birth_sort ON person(birth_date_sort);
CREATE INDEX idx_person_death_sort ON person(death_date_sort);
CREATE INDEX idx_person_name_norm ON person(name_norm);
CREATE INDEX idx_person_deleted ON person(deleted_at);
CREATE INDEX idx_person_primary_media ON person(primary_media_id);

CREATE TABLE family (
  id TEXT PRIMARY KEY,
  partner1_id TEXT REFERENCES person(id),
  partner2_id TEXT REFERENCES person(id),
  kind TEXT NOT NULL DEFAULT 'unknown' CHECK (kind IN ('married','partners','unknown')),
  marriage_date TEXT,
  marriage_date_sort INTEGER,
  marriage_place TEXT,
  divorce_date TEXT,
  notes TEXT,
  external_ids TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_family_partner1 ON family(partner1_id);
CREATE INDEX idx_family_partner2 ON family(partner2_id);
CREATE INDEX idx_family_marriage_sort ON family(marriage_date_sort);

CREATE TABLE family_child (
  family_id TEXT NOT NULL REFERENCES family(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES person(id),
  relation TEXT NOT NULL DEFAULT 'birth' CHECK (relation IN ('birth','adopted','step','foster','unknown')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (family_id, child_id)
);
CREATE INDEX idx_family_child_child ON family_child(child_id);

CREATE TABLE event (
  id TEXT PRIMARY KEY,
  person_id TEXT REFERENCES person(id),
  family_id TEXT REFERENCES family(id),
  type TEXT NOT NULL,
  custom_type TEXT,
  date TEXT,
  date_sort INTEGER,
  place TEXT,
  description TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_event_person ON event(person_id, date_sort);
CREATE INDEX idx_event_family ON event(family_id, date_sort);

CREATE TABLE media (
  id TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  original_name TEXT,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  title TEXT,
  description TEXT,
  date TEXT,
  date_sort INTEGER,
  place TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_media_date_sort ON media(date_sort);

CREATE TABLE media_link (
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  person_id TEXT REFERENCES person(id),
  family_id TEXT REFERENCES family(id),
  event_id TEXT REFERENCES event(id) ON DELETE CASCADE,
  is_primary INTEGER NOT NULL DEFAULT 0,
  crop TEXT
);
CREATE INDEX idx_media_link_media ON media_link(media_id);
CREATE INDEX idx_media_link_person ON media_link(person_id);
CREATE INDEX idx_media_link_family ON media_link(family_id);
CREATE INDEX idx_media_link_event ON media_link(event_id);

CREATE TABLE source (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT,
  publication TEXT,
  repository TEXT,
  url TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_source_title ON source(title);

CREATE TABLE citation (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  person_id TEXT REFERENCES person(id),
  family_id TEXT REFERENCES family(id),
  event_id TEXT REFERENCES event(id) ON DELETE CASCADE,
  page TEXT,
  quality INTEGER CHECK (quality BETWEEN 0 AND 3),
  text TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_citation_source ON citation(source_id);
CREATE INDEX idx_citation_person ON citation(person_id);
CREATE INDEX idx_citation_family ON citation(family_id);
CREATE INDEX idx_citation_event ON citation(event_id);

CREATE TABLE research_task (
  id TEXT PRIMARY KEY,
  person_id TEXT REFERENCES person(id),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','doing','done')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_research_task_person ON research_task(person_id);
CREATE INDEX idx_research_task_status ON research_task(status, updated_at);

CREATE TABLE app_user (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner','editor','viewer')),
  created_at TEXT NOT NULL
);

CREATE TABLE session (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_session_user ON session(user_id);
CREATE INDEX idx_session_expires ON session(expires_at);

CREATE TABLE api_token (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX idx_api_token_user ON api_token(user_id);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create','update','delete','merge','import')),
  entity TEXT NOT NULL,
  entity_id TEXT,
  before TEXT,
  after TEXT
);
CREATE INDEX idx_audit_at ON audit_log(at);
CREATE INDEX idx_audit_entity ON audit_log(entity, entity_id);

CREATE VIRTUAL TABLE person_fts USING fts5(
  given_names, surname, birth_surname, nickname, birth_place, death_place, occupation, bio,
  content='person', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER person_fts_ai AFTER INSERT ON person BEGIN
  INSERT INTO person_fts(rowid, given_names, surname, birth_surname, nickname, birth_place, death_place, occupation, bio)
  VALUES (new.rowid, new.given_names, new.surname, new.birth_surname, new.nickname, new.birth_place, new.death_place, new.occupation, new.bio);
END;

CREATE TRIGGER person_fts_ad AFTER DELETE ON person BEGIN
  INSERT INTO person_fts(person_fts, rowid, given_names, surname, birth_surname, nickname, birth_place, death_place, occupation, bio)
  VALUES ('delete', old.rowid, old.given_names, old.surname, old.birth_surname, old.nickname, old.birth_place, old.death_place, old.occupation, old.bio);
END;

CREATE TRIGGER person_fts_au AFTER UPDATE ON person BEGIN
  INSERT INTO person_fts(person_fts, rowid, given_names, surname, birth_surname, nickname, birth_place, death_place, occupation, bio)
  VALUES ('delete', old.rowid, old.given_names, old.surname, old.birth_surname, old.nickname, old.birth_place, old.death_place, old.occupation, old.bio);
  INSERT INTO person_fts(rowid, given_names, surname, birth_surname, nickname, birth_place, death_place, occupation, bio)
  VALUES (new.rowid, new.given_names, new.surname, new.birth_surname, new.nickname, new.birth_place, new.death_place, new.occupation, new.bio);
END;
`,
  },
  {
    name: "002_settings",
    sql: `-- Instance settings (home person, tree name). Kept byte-identical to MIGRATIONS[1].sql in ../migrations.ts
-- (a test enforces this).

CREATE TABLE app_setting (
  key TEXT PRIMARY KEY,
  value TEXT
);
`,
  },
  {
    name: "003_invites",
    sql: `-- One-time family invitations. Kept byte-identical to MIGRATIONS[2].sql in ../migrations.ts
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
`,
  },
];
