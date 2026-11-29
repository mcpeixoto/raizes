import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrate, openDb } from './db.js';
import { MIGRATIONS } from './migrations.js';

describe('openDb', () => {
  it('embedded migrations match the .sql files', () => {
    for (const m of MIGRATIONS) {
      const file = readFileSync(new URL(`./migrations/${m.name}.sql`, import.meta.url), 'utf8');
      expect(m.sql).toBe(file);
    }
  });

  it('creates every table in memory with foreign keys on', () => {
    const db = openDb(':memory:');
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table')").all() as { name: string }[]).map((r) => r.name);
    for (const t of ['person', 'family', 'family_child', 'event', 'media', 'media_link', 'source', 'citation', 'research_task',
      'app_user', 'session', 'api_token', 'audit_log', 'person_fts', 'schema_migrations']) {
      expect(tables).toContain(t);
    }
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('applies migrations once and uses WAL on disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'raizes-'));
    try {
      const path = join(dir, 'test.db');
      const db = openDb(path);
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
      db.close();
      const again = openDb(path);
      expect(migrate(again)).toEqual([]);
      const n = (again.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as { n: number }).n;
      expect(n).toBe(MIGRATIONS.length);
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
