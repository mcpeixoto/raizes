// Full-text people search: FTS5 with prefix matching (diacritics removed by the tokenizer),
// falling back to a substring match on the normalised name column.
import type { Db } from './db.js';
import { normalizeText, summariesByIds } from './rows.js';
import type { PersonSummary } from './types.js';

function ftsQuery(q: string): string | null {
  const tokens = normalizeText(q).split(' ').filter(Boolean);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' ');
}

/** Ordered ids of non-deleted people matching `q` (best first). */
export function searchPersonIds(db: Db, q: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (ids: string[]) => {
    for (const id of ids) if (!seen.has(id)) (seen.add(id), out.push(id));
  };
  const fq = ftsQuery(q);
  if (fq) {
    try {
      const rows = db
        .prepare(
          `SELECT p.id FROM person_fts JOIN person p ON p.rowid = person_fts.rowid
           WHERE person_fts MATCH ? AND p.deleted_at IS NULL
           ORDER BY bm25(person_fts, 10.0, 10.0, 8.0, 6.0, 2.0, 2.0, 2.0, 1.0), p.surname, p.given_names`,
        )
        .all(fq) as { id: string }[];
      add(rows.map((r) => r.id));
    } catch {
      // malformed FTS expression: rely on the fallback below
    }
  }
  const norm = normalizeText(q);
  if (norm) {
    const like = `%${norm.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const rows = db
      .prepare(
        `SELECT id FROM person WHERE deleted_at IS NULL AND name_norm LIKE ? ESCAPE '\\'
         ORDER BY surname, given_names`,
      )
      .all(like) as { id: string }[];
    add(rows.map((r) => r.id));
  }
  return out;
}

export function searchPeople(db: Db, q: string, limit = 20): PersonSummary[] {
  return summariesByIds(db, searchPersonIds(db, q).slice(0, Math.max(0, limit)));
}
