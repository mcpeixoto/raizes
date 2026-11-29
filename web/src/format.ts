import type { EventRec, Person, PersonSummary } from './api/types';

export function personName(p: Pick<Person, 'given_names' | 'surname'>): string {
  return [p.given_names, p.surname].filter(Boolean).join(' ') || '?';
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((w) => w.length > 0 && w !== '?');
  if (parts.length === 0) return '?';
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

export function lifeSpan(p: Pick<PersonSummary, 'birth_year' | 'death_year'>): string {
  if (!p.birth_year && !p.death_year) return '';
  return `${p.birth_year ?? '?'}–${p.death_year ?? ''}`;
}

/** Events in date order; undated ones keep their order at the end. */
export function sortEvents(events: EventRec[]): EventRec[] {
  return events
    .map((e, i) => ({ e, i }))
    .sort((x, y) => {
      const a = x.e.date_sort;
      const b = y.e.date_sort;
      if (a == null && b == null) return x.i - y.i;
      if (a == null) return 1;
      if (b == null) return -1;
      return a - b || x.i - y.i;
    })
    .map((x) => x.e);
}

export function formatDateTime(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang === 'pt' ? 'pt-PT' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}
