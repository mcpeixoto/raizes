// Row <-> domain mapping shared by repo, search and kinship. Internal module.
import type { Db } from './db.js';
import type {
  Citation, EventRec, ExternalIds, Family, FamilyKind, Media, Person, PersonSummary, ResearchTask, Sex, Source,
} from './types.js';

export interface PersonRow {
  id: string;
  given_names: string | null;
  surname: string | null;
  birth_surname: string | null;
  nickname: string | null;
  sex: string;
  birth_date: string | null;
  birth_date_sort: number | null;
  birth_place: string | null;
  death_date: string | null;
  death_date_sort: number | null;
  death_place: string | null;
  is_living: number | null;
  occupation: string | null;
  bio: string | null;
  external_ids: string;
  primary_media_id: string | null;
  name_norm: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface FamilyRow {
  id: string;
  partner1_id: string | null;
  partner2_id: string | null;
  kind: string;
  marriage_date: string | null;
  marriage_date_sort: number | null;
  marriage_place: string | null;
  divorce_date: string | null;
  notes: string | null;
  external_ids: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** Lower-case, accent-free, single-spaced. Used for duplicate detection and search fallback. */
export function normalizeText(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function nameNorm(given: string | null | undefined, surname: string | null | undefined): string {
  return normalizeText(`${given ?? ''} ${surname ?? ''}`);
}

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (s == null || s === '') return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function toPerson(r: PersonRow): Person {
  return {
    id: r.id,
    given_names: r.given_names,
    surname: r.surname,
    birth_surname: r.birth_surname,
    nickname: r.nickname,
    sex: (['M', 'F', 'U'].includes(r.sex) ? r.sex : 'U') as Sex,
    birth_date: r.birth_date,
    birth_date_sort: r.birth_date_sort,
    birth_place: r.birth_place,
    death_date: r.death_date,
    death_date_sort: r.death_date_sort,
    death_place: r.death_place,
    is_living: r.is_living === null ? null : r.is_living === 1,
    occupation: r.occupation,
    bio: r.bio,
    external_ids: parseJson<ExternalIds>(r.external_ids, {}),
    primary_media_id: r.primary_media_id,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function yearOfSort(sort: number | null): number | null {
  if (sort === null || sort === undefined) return null;
  const y = Math.floor(sort / 10000);
  return y > 0 ? y : null;
}

/**
 * Living status for display: an explicit flag wins; otherwise someone with no death date born
 * within the last 110 years is treated as living, someone older or with a death date is not.
 */
export function effectiveLiving(
  p: { is_living: boolean | null; death_date: string | null; death_date_sort: number | null; birth_date_sort: number | null },
  now = new Date(),
): boolean | null {
  if (p.is_living !== null) return p.is_living;
  if (p.death_date || p.death_date_sort) return false;
  const by = yearOfSort(p.birth_date_sort);
  if (by === null) return null;
  return by > now.getUTCFullYear() - 110;
}

export function displayName(p: { given_names: string | null; surname: string | null; nickname?: string | null }): string {
  const n = [p.given_names, p.surname].filter((x) => x && x.trim()).join(' ').trim();
  return n || p.nickname || '?';
}

export function mediaUrl(fileName: string): string {
  return `/media/${fileName}`;
}

export function toSummary(p: Person, photoFile: string | null): PersonSummary {
  return {
    id: p.id,
    display_name: displayName(p),
    sex: p.sex,
    birth_year: yearOfSort(p.birth_date_sort),
    death_year: yearOfSort(p.death_date_sort),
    birth_place: p.birth_place,
    is_living: effectiveLiving(p),
    photo_url: photoFile ? mediaUrl(photoFile) : null,
  };
}

const SUMMARY_SQL = `SELECT p.*, m.file_name AS photo_file FROM person p
  LEFT JOIN media m ON m.id = p.primary_media_id`;

/** Summaries for the given ids, in the given order; deleted and unknown ids are dropped. */
export function summariesByIds(db: Db, ids: readonly string[]): PersonSummary[] {
  if (ids.length === 0) return [];
  const out = new Map<string, PersonSummary>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = db
      .prepare(`${SUMMARY_SQL} WHERE p.deleted_at IS NULL AND p.id IN (${chunk.map(() => '?').join(',')})`)
      .all(...chunk) as (PersonRow & { photo_file: string | null })[];
    for (const r of rows) out.set(r.id, toSummary(toPerson(r), r.photo_file));
  }
  return ids.map((id) => out.get(id)).filter((x): x is PersonSummary => !!x);
}

export function toFamily(r: FamilyRow, children: Family['children']): Family {
  return {
    id: r.id,
    partner1_id: r.partner1_id,
    partner2_id: r.partner2_id,
    kind: (['married', 'partners', 'unknown'].includes(r.kind) ? r.kind : 'unknown') as FamilyKind,
    marriage_date: r.marriage_date,
    marriage_date_sort: r.marriage_date_sort,
    marriage_place: r.marriage_place,
    divorce_date: r.divorce_date,
    notes: r.notes,
    external_ids: parseJson<ExternalIds>(r.external_ids, {}),
    children,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function toEvent(r: EventRec): EventRec {
  return { ...r };
}

export function toMedia(r: Omit<Media, 'url'>): Media {
  return { ...r, url: mediaUrl(r.file_name) };
}

export function toSource(r: Source): Source {
  return { ...r };
}

export function toCitation(r: Citation): Citation {
  return { ...r };
}

export function toTask(r: ResearchTask): ResearchTask {
  return { ...r };
}

/** Parents through non-step, non-foster links, for kinship. */
export function bloodParents(db: Db, personId: string): string[] {
  const rows = db
    .prepare(
      `SELECT f.partner1_id AS a, f.partner2_id AS b FROM family_child fc
       JOIN family f ON f.id = fc.family_id AND f.deleted_at IS NULL
       WHERE fc.child_id = ? AND fc.relation NOT IN ('step','foster')`,
    )
    .all(personId) as { a: string | null; b: string | null }[];
  const out = new Set<string>();
  for (const r of rows) {
    if (r.a) out.add(r.a);
    if (r.b) out.add(r.b);
  }
  return [...out].filter((id) => isActivePerson(db, id));
}

export function isActivePerson(db: Db, id: string): boolean {
  return !!db.prepare('SELECT 1 FROM person WHERE id = ? AND deleted_at IS NULL').get(id);
}
