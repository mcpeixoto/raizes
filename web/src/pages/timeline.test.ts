import { describe, expect, it } from 'vitest';
import type { EventRec, PersonSummary } from '../api/types';
import { summary } from '../test/fixtures';
import { buildRows, filterRows, groupByDecade, sortRows, typesIn } from './timeline';

// Invented people only.
const ts = '2026-01-01T00:00:00.000Z';
const person = (id: string, name: string, birth: number | null, death: number | null = null): PersonSummary => ({
  ...summary(id, name, 'U', birth),
  death_year: death,
});
const ev = (id: string, type: string, date_sort: number | null, who: { person_id?: string; family_id?: string }): EventRec => ({
  id, person_id: who.person_id ?? null, family_id: who.family_id ?? null, type, custom_type: null,
  date: date_sort ? String(Math.floor(date_sort / 10000)) : null, date_sort, place: null, description: null, notes: null, created_at: ts, updated_at: ts,
});

const people = [person('a', 'Amélia Rocha', 1921, 1999), person('b', 'Belmiro Souto', 1918), person('c', 'Custódio Rocha', null)];
const events = [
  ev('e1', 'MARR', 19450600, { family_id: 'f1' }),
  ev('e2', 'BIRT', 19180301, { person_id: 'b' }), // replaces b's year-only birth row
  ev('e3', 'RESI', null, { person_id: 'c' }),
  ev('e4', 'EMIG', 19290000, { person_id: 'a' }),
];
const partners = new Map([['f1', ['a', 'b']]]);

describe('buildRows', () => {
  it('adds births and deaths from people unless an event already covers them', () => {
    const rows = buildRows(people, events, partners);
    const keys = rows.map((r) => r.key).sort();
    expect(keys).toEqual(['b:a', 'd:a', 'e:e1', 'e:e2', 'e:e3', 'e:e4']);
    expect(rows.find((r) => r.key === 'e:e1')?.personIds).toEqual(['a', 'b']);
    expect(rows.find((r) => r.key === 'b:a')).toMatchObject({ type: 'BIRT', sort: 19210000, year: 1921 });
  });
});

describe('sortRows and groupByDecade', () => {
  const rows = buildRows(people, events, partners);

  it('groups newest first by decade with undated rows last', () => {
    const groups = groupByDecade(sortRows(rows, 'newest'));
    expect(groups.map((g) => g.decade)).toEqual([1990, 1940, 1920, 1910, null]);
    expect(groups[2].rows.map((r) => r.key)).toEqual(['e:e4', 'b:a']);
    expect(groups[4].rows.map((r) => r.key)).toEqual(['e:e3']);
  });

  it('groups oldest first', () => {
    const groups = groupByDecade(sortRows(rows, 'oldest'));
    expect(groups.map((g) => g.decade)).toEqual([1910, 1920, 1940, 1990, null]);
    expect(groups[1].rows.map((r) => r.key)).toEqual(['b:a', 'e:e4']);
  });

  it('lists types with births and deaths first', () => {
    expect(typesIn(rows)).toEqual(['BIRT', 'DEAT', 'EMIG', 'MARR', 'RESI']);
  });
});

describe('filterRows', () => {
  const rows = buildRows(people, events, partners);

  it('filters by event type', () => {
    expect(filterRows(rows, { type: 'BIRT' }).map((r) => r.key).sort()).toEqual(['b:a', 'e:e2']);
  });

  it('keeps rows about anyone in the surname set, couples included', () => {
    const rocha = new Set(['a', 'c']);
    expect(filterRows(rows, { people: rocha }).map((r) => r.key).sort()).toEqual(['b:a', 'd:a', 'e:e1', 'e:e3', 'e:e4']);
  });

  it('combines filters', () => {
    expect(filterRows(rows, { type: 'MARR', ancestors: new Set(['b']) }).map((r) => r.key)).toEqual(['e:e1']);
    expect(filterRows(rows, { type: 'EMIG', ancestors: new Set(['b']) })).toEqual([]);
  });
});
