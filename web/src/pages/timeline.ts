// Rows for the family timeline (/cronologia): births and deaths from people, plus every event.
import type { EventRec, PersonSummary } from '../api/types';

export interface TimelineRow {
  key: string;
  /** YYYYMMDD sort key (unknown month/day are 00), or null when undated. */
  sort: number | null;
  year: number | null;
  /** GEDCOM tag. */
  type: string;
  customType: string | null;
  /** The date as written, when there is one. */
  date: string | null;
  place: string | null;
  description: string | null;
  /** The person, or the couple for a family event. */
  personIds: string[];
}

export type Order = 'newest' | 'oldest';

const yearOf = (sort: number | null) => (sort && sort > 0 ? Math.floor(sort / 10000) : null);

/**
 * One row per event, plus a birth and a death row for each person whose year is known and who
 * has no BIRT or DEAT event of their own (imports keep those on the person, not as events).
 */
export function buildRows(
  people: PersonSummary[],
  events: EventRec[],
  familyPartners: Map<string, (string | null)[]> = new Map(),
): TimelineRow[] {
  const rows: TimelineRow[] = [];
  const hasEvent = new Set<string>();
  for (const e of events) {
    const personIds = e.person_id ? [e.person_id] : (familyPartners.get(e.family_id ?? '') ?? []).filter((x): x is string => !!x);
    if (e.person_id && (e.type === 'BIRT' || e.type === 'DEAT')) hasEvent.add(`${e.type}:${e.person_id}`);
    rows.push({
      key: `e:${e.id}`,
      sort: e.date_sort && e.date_sort > 0 ? e.date_sort : null,
      year: yearOf(e.date_sort),
      type: e.type,
      customType: e.custom_type,
      date: e.date,
      place: e.place,
      description: e.description,
      personIds,
    });
  }
  for (const p of people) {
    if (p.birth_year && !hasEvent.has(`BIRT:${p.id}`)) {
      rows.push({ key: `b:${p.id}`, sort: p.birth_year * 10000, year: p.birth_year, type: 'BIRT', customType: null, date: String(p.birth_year), place: p.birth_place, description: null, personIds: [p.id] });
    }
    if (p.death_year && !hasEvent.has(`DEAT:${p.id}`)) {
      rows.push({ key: `d:${p.id}`, sort: p.death_year * 10000, year: p.death_year, type: 'DEAT', customType: null, date: String(p.death_year), place: null, description: null, personIds: [p.id] });
    }
  }
  return rows;
}

export interface TimelineFilters {
  /** GEDCOM tag, or empty for all. */
  type?: string;
  /** Keep rows about at least one of these people (surname filter). */
  people?: Set<string> | null;
  /** Keep rows about at least one direct ancestor (or the home person). */
  ancestors?: Set<string> | null;
}

export function filterRows(rows: TimelineRow[], f: TimelineFilters): TimelineRow[] {
  const about = (r: TimelineRow, set: Set<string>) => r.personIds.some((id) => set.has(id));
  return rows.filter(
    (r) => (!f.type || r.type === f.type) && (!f.people || about(r, f.people)) && (!f.ancestors || about(r, f.ancestors)),
  );
}

/** Dated rows by date in the chosen direction; undated rows always last, in their given order. */
export function sortRows(rows: TimelineRow[], order: Order): TimelineRow[] {
  const dir = order === 'oldest' ? 1 : -1;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      if (a.r.sort == null && b.r.sort == null) return a.i - b.i;
      if (a.r.sort == null) return 1;
      if (b.r.sort == null) return -1;
      return (a.r.sort - b.r.sort) * dir || a.i - b.i;
    })
    .map((x) => x.r);
}

export interface DecadeGroup {
  /** 1920 for 1920–1929; null for undated rows. */
  decade: number | null;
  rows: TimelineRow[];
}

/** Consecutive rows of the same decade, in the order given (sort first). */
export function groupByDecade(rows: TimelineRow[]): DecadeGroup[] {
  const groups: DecadeGroup[] = [];
  for (const r of rows) {
    const decade = r.year == null ? null : Math.floor(r.year / 10) * 10;
    const last = groups[groups.length - 1];
    if (last && last.decade === decade) last.rows.push(r);
    else groups.push({ decade, rows: [r] });
  }
  return groups;
}

/** Event types present, births and deaths first, then by tag. */
export function typesIn(rows: TimelineRow[]): string[] {
  const rank = (t: string) => (t === 'BIRT' ? 0 : t === 'DEAT' ? 1 : 2);
  return [...new Set(rows.map((r) => r.type))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
