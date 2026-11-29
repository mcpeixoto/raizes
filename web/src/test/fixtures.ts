// Invented people only. Nothing here is real family data.
import type { EventRec, PersonDetail, PersonSummary } from '../api/types';

const ts = '2026-01-01T00:00:00.000Z';

export function summary(id: string, display_name: string, sex: 'M' | 'F' | 'U', birth_year: number | null = null): PersonSummary {
  return { id, display_name, sex, birth_year, death_year: null, birth_place: null, is_living: null, photo_url: null };
}

function event(id: string, type: string, date: string | null, date_sort: number | null, place: string | null = null): EventRec {
  return { id, person_id: 'p-ana', family_id: null, type, custom_type: null, date, date_sort, place, description: null, notes: null, created_at: ts, updated_at: ts };
}

export const ana: PersonDetail = {
  person: {
    id: 'p-ana',
    given_names: 'Ana Lúcia',
    surname: 'Ventoinha',
    birth_surname: null,
    nickname: 'Lucinha',
    sex: 'F',
    birth_date: '3 FEB 1901',
    birth_date_sort: 19010203,
    birth_place: 'Vila Inventada',
    death_date: 'ABT 1980',
    death_date_sort: 19800000,
    death_place: null,
    is_living: false,
    occupation: 'Costureira',
    bio: 'Fazia **vestidos** para a aldeia.\n\n<script>alert(1)</script>',
    external_ids: {},
    primary_media_id: null,
    created_at: ts,
    updated_at: ts,
  },
  parents: [summary('p-joaquim', 'Joaquim Ventoinha', 'M', 1870), summary('p-rosa', 'Rosa Abrunho', 'F', 1875)],
  families: [
    {
      family: {
        id: 'f-1', partner1_id: 'p-bento', partner2_id: 'p-ana', kind: 'married', marriage_date: '1925', marriage_date_sort: 19250000,
        marriage_place: null, divorce_date: null, notes: null, external_ids: {}, children: [], created_at: ts, updated_at: ts,
      },
      partner: summary('p-bento', 'Bento Carriço', 'M', 1898),
      children: [summary('p-zeca', 'Zeca Carriço', 'M', 1927), summary('p-mila', 'Mila Carriço', 'F', 1930)],
    },
  ],
  siblings: [{ ...summary('p-tó', 'Tó Ventoinha', 'M', 1904), half: true }],
  // Deliberately out of order: the page must sort by date_sort.
  events: [
    event('e-death', 'DEAT', 'ABT 1980', 19800000),
    event('e-undated', 'RESI', null, null, 'Lugar Sem Data'),
    event('e-birth', 'BIRT', '3 FEB 1901', 19010203, 'Vila Inventada'),
    event('e-emig', 'EMIG', '1950', 19500000, 'Porto Fictício'),
  ],
  media: [],
  citations: [],
  tasks: [{ id: 't-1', person_id: 'p-ana', title: 'Encontrar registo de baptismo', status: 'open', notes: null, created_at: ts, updated_at: ts }],
};

/** fetch mock routing by "METHOD path" prefix; records every call. */
export function mockFetch(routes: Record<string, unknown | ((url: string, init?: RequestInit) => unknown)>) {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body });
    const path = url.split('?')[0];
    const key = Object.keys(routes).find((k) => k === `${method} ${path}`) ?? Object.keys(routes).find((k) => `${method} ${url}`.startsWith(k));
    if (!key) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    const r = routes[key];
    const value = typeof r === 'function' ? (r as (u: string, i?: RequestInit) => unknown)(url, init) : r;
    if (value instanceof Response) return value;
    return new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  globalThis.fetch = fn as typeof fetch;
  return calls;
}
