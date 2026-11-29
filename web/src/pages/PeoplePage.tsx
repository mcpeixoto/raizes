import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { PeopleFilters, PeopleSort } from '../api/types';
import { Icon } from '../components/Icon';
import { PersonChip } from '../components/PersonChip';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import { useAsync, useDebounced } from '../hooks';
import { useI18n, type MsgKey } from '../i18n';

export const PEOPLE_PAGE_SIZE = 25;
const SORTS: PeopleSort[] = ['name', 'birth', '-birth', 'updated'];
const TEXT_KEYS = ['q', 'surname', 'place', 'born_from', 'born_to'] as const;
type TextKey = (typeof TEXT_KEYS)[number];

function year(v: string | null): number | undefined {
  if (!v || !/^\d{1,4}$/.test(v.trim())) return undefined;
  return Number(v.trim());
}

/** Reads the /pessoas URL into the filters GET /api/people takes. Bad values are dropped. */
export function peopleQuery(params: URLSearchParams, pageSize = PEOPLE_PAGE_SIZE): PeopleFilters {
  const text = (k: string) => params.get(k)?.trim() || undefined;
  const living = params.get('living');
  const sort = params.get('sort') as PeopleSort | null;
  const page = Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1);
  return {
    q: text('q'),
    surname: text('surname'),
    place: text('place'),
    born_from: year(params.get('born_from')),
    born_to: year(params.get('born_to')),
    living: living === 'true' ? true : living === 'false' ? false : undefined,
    sort: sort && SORTS.includes(sort) ? sort : 'name',
    limit: pageSize,
    offset: (page - 1) * pageSize,
  };
}

/** /pessoas: every person, filtered and sorted on the server; the URL holds the filters. */
export function PeoplePage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const query = peopleQuery(params);
  const key = JSON.stringify(query);
  const res = useAsync(() => api.searchPeople(query), [key]);
  const page = Math.floor((query.offset ?? 0) / PEOPLE_PAGE_SIZE) + 1;

  // Text fields edit a local copy that reaches the URL after a short pause.
  const [draft, setDraft] = useState<Record<TextKey, string>>(() => readDraft(params));
  const debounced = useDebounced(draft, 300);
  useEffect(() => {
    setDraft(readDraft(params));
    // Only when the URL changes from outside (links, back button).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [TEXT_KEYS.map((k) => params.get(k) ?? '').join('|')]);
  useEffect(() => {
    const next = new URLSearchParams(params);
    let changed = false;
    for (const k of TEXT_KEYS) {
      const v = debounced[k].trim();
      if ((params.get(k) ?? '') !== v) {
        changed = true;
        if (v) next.set(k, v);
        else next.delete(k);
      }
    }
    if (changed) {
      next.delete('page');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  function setParam(k: string, v: string | null) {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next);
  }

  function sortBy(col: 'name' | 'birth') {
    if (col === 'name') setParam('sort', null);
    else setParam('sort', query.sort === 'birth' ? '-birth' : 'birth');
  }

  const total = res.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PEOPLE_PAGE_SIZE));
  const filtered = TEXT_KEYS.some((k) => params.get(k)) || params.get('living');
  const field = (k: TextKey, label: MsgKey, extra: { placeholder?: string; inputMode?: 'numeric'; className?: string } = {}) => (
    <div className={`field ${extra.className ?? ''}`}>
      <label htmlFor={`pf-${k}`}>{t(label)}</label>
      <input
        id={`pf-${k}`}
        type={k === 'q' ? 'search' : 'text'}
        inputMode={extra.inputMode}
        placeholder={extra.placeholder}
        value={draft[k]}
        onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
      />
    </div>
  );

  return (
    <div className="people-page">
      <PageHeader title={t('people.title')} lede={t('people.lede')}>
        <Link className="button" to="/apelidos">
          <Icon name="letters" />
          {t('nav.surnames')}
        </Link>
      </PageHeader>

      <form className="card filters" role="search" aria-label={t('people.filters')} onSubmit={(e) => e.preventDefault()}>
        {field('q', 'people.q', { placeholder: t('people.q.placeholder'), className: 'field-q' })}
        {field('surname', 'people.surname')}
        {field('place', 'people.place', { placeholder: t('people.place.placeholder') })}
        {field('born_from', 'people.bornFrom', { inputMode: 'numeric' })}
        {field('born_to', 'people.bornTo', { inputMode: 'numeric' })}
        <div className="field">
          <label htmlFor="pf-living">{t('people.status')}</label>
          <select id="pf-living" value={params.get('living') ?? ''} onChange={(e) => setParam('living', e.target.value || null)}>
            <option value="">{t('people.status.all')}</option>
            <option value="true">{t('people.status.living')}</option>
            <option value="false">{t('people.status.dead')}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="pf-sort">{t('people.sort')}</label>
          <select id="pf-sort" value={query.sort} onChange={(e) => setParam('sort', e.target.value === 'name' ? null : e.target.value)}>
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t(`people.sort.${s}` as MsgKey)}
              </option>
            ))}
          </select>
        </div>
      </form>

      <div className="filters-foot">
        <p className="muted num" aria-live="polite" style={{ margin: 0 }}>
          {res.data ? (total === 1 ? t('people.count.one') : t('people.count', { n: total })) : ' '}
        </p>
        {filtered && (
          <button type="button" className="small ghost" onClick={() => setParams(new URLSearchParams(), { replace: false })}>
            <Icon name="close" />
            {t('people.clear')}
          </button>
        )}
      </div>

      {res.error && <p className="error">{t('common.error', { msg: res.error.message })}</p>}
      {res.loading && !res.data && (
        <div className="card">
          <Skeleton lines={6} avatar />
        </div>
      )}
      {res.data && res.data.items.length === 0 && (
        <EmptyState icon="search" title={t('people.emptyTitle')}>
          {t('people.empty')}
        </EmptyState>
      )}
      {res.data && res.data.items.length > 0 && (
        <div className="table-wrap" aria-busy={res.loading}>
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col" aria-sort={query.sort === 'name' ? 'ascending' : undefined}>
                  <button type="button" className="sort-btn" aria-pressed={query.sort === 'name'} onClick={() => sortBy('name')}>
                    {t('people.col.name')}
                    {query.sort === 'name' && ' ↑'}
                  </button>
                </th>
                <th scope="col" aria-sort={query.sort === 'birth' ? 'ascending' : query.sort === '-birth' ? 'descending' : undefined}>
                  <button type="button" className="sort-btn" aria-pressed={query.sort === 'birth' || query.sort === '-birth'} onClick={() => sortBy('birth')}>
                    {t('people.col.born')}
                    {query.sort === 'birth' ? ' ↑' : query.sort === '-birth' ? ' ↓' : ''}
                  </button>
                </th>
                <th scope="col">{t('people.col.died')}</th>
                <th scope="col">{t('people.col.place')}</th>
              </tr>
            </thead>
            <tbody>
              {res.data.items.map((p) => (
                <tr key={p.id} data-testid="person-row">
                  <td className="cell-name">
                    <PersonChip p={{ ...p, birth_year: null, death_year: null }} />
                  </td>
                  <td className="num" data-label={t('people.col.born')}>
                    {p.birth_year ?? ''}
                  </td>
                  <td className="num" data-label={t('people.col.died')}>
                    {p.is_living ? (
                      <span>
                        <span className="living-dot" aria-hidden="true" />
                        {t('people.living')}
                      </span>
                    ) : (
                      (p.death_year ?? '')
                    )}
                  </td>
                  <td data-label={t('people.col.place')}>{p.birth_place ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {res.data && pages > 1 && (
        <nav className="pager" aria-label={t('people.page', { n: page, m: pages })}>
          <button type="button" className="small" disabled={page <= 1} onClick={() => setParam('page', page - 1 > 1 ? String(page - 1) : null)}>
            ‹ {t('common.prev')}
          </button>
          <span className="muted num">{t('people.page', { n: page, m: pages })}</span>
          <button type="button" className="small" disabled={page >= pages} onClick={() => setParam('page', String(page + 1))}>
            {t('common.next')} ›
          </button>
        </nav>
      )}
    </div>
  );
}

function readDraft(params: URLSearchParams): Record<TextKey, string> {
  return Object.fromEntries(TEXT_KEYS.map((k) => [k, params.get(k) ?? ''])) as Record<TextKey, string>;
}
