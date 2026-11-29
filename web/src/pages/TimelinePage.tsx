import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { PersonSummary } from '../api/types';
import { useHomePerson } from '../components/HomePerson';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import { useAsync } from '../hooks';
import { eventLabel, useI18n } from '../i18n';
import { ancestorIds } from './fan';
import { buildRows, filterRows, groupByDecade, sortRows, typesIn, type Order } from './timeline';

/** Above this many rows the list is paged so the DOM stays small. */
export const PAGE_THRESHOLD = 500;
export const PAGE_SIZE = 200;
/** Deepest ancestry the tree endpoint serves. */
const ANCESTOR_DEPTH = 12;

/** Runs `fn` over `items` with at most `n` in flight. */
async function mapLimit<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

/** `/cronologia`: every dated thing in the tree, grouped by decade. */
export function TimelinePage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const [home] = useHomePerson();
  const order: Order = params.get('ordem') === 'antigos' ? 'oldest' : 'newest';
  const type = params.get('tipo') ?? '';
  const surname = params.get('apelido') ?? '';
  const mine = params.get('meus') === '1';
  const [page, setPage] = useState(1);

  const base = useAsync(async () => {
    const [people, events] = await Promise.all([api.allPeople(), api.listEvents()]);
    const familyIds = [...new Set(events.filter((e) => !e.person_id && e.family_id).map((e) => e.family_id!))];
    const families = await mapLimit(familyIds, 6, (id) => api.getFamily(id).catch(() => null));
    const partners = new Map<string, (string | null)[]>();
    for (const f of families) if (f) partners.set(f.id, [f.partner1_id, f.partner2_id]);
    return { people, rows: buildRows(people, events, partners) };
  }, []);
  const surnames = useAsync(() => api.surnames(), []);
  const surnamePeople = useAsync(
    async () => (surname ? new Set((await api.allPeople({ surname })).map((p) => p.id)) : null),
    [surname],
  );
  const ancestors = useAsync(
    async () => (mine && home ? ancestorIds(await api.tree(home, ANCESTOR_DEPTH, 0), home) : null),
    [mine, home],
  );

  const names = useMemo(() => new Map((base.data?.people ?? []).map((p) => [p.id, p])), [base.data]);
  const rows = useMemo(
    () =>
      base.data
        ? sortRows(filterRows(base.data.rows, { type, people: surnamePeople.data ?? null, ancestors: ancestors.data ?? null }), order)
        : [],
    [base.data, type, surnamePeople.data, ancestors.data, order],
  );
  const types = useMemo(() => (base.data ? typesIn(base.data.rows) : []), [base.data]);

  useEffect(() => setPage(1), [type, surname, mine, order]);
  const paged = rows.length > PAGE_THRESHOLD;
  const pages = paged ? Math.ceil(rows.length / PAGE_SIZE) : 1;
  const current = Math.min(page, pages);
  const visible = paged ? rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE) : rows;
  const groups = useMemo(() => groupByDecade(visible), [visible]);

  function setParam(key: string, v: string | null) {
    const next = new URLSearchParams(params);
    if (v === null || v === '') next.delete(key);
    else next.set(key, v);
    setParams(next, { replace: true });
  }

  const filtering = surnamePeople.loading || ancestors.loading;

  return (
    <div className="timeline-page">
      <PageHeader title={t('timeline.title')} lede={t('timeline.lede')} />
      <div className="filters timeline-filters">
        <div className="field">
          <span className="field-label" id="tl-order">{t('timeline.order')}</span>
          <div className="segmented" role="group" aria-labelledby="tl-order">
            <button type="button" aria-pressed={order === 'newest'} onClick={() => setParam('ordem', null)}>
              {t('timeline.newest')}
            </button>
            <button type="button" aria-pressed={order === 'oldest'} onClick={() => setParam('ordem', 'antigos')}>
              {t('timeline.oldest')}
            </button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="tl-type">{t('timeline.type')}</label>
          <select id="tl-type" value={type} onChange={(e) => setParam('tipo', e.target.value)}>
            <option value="">{t('timeline.allTypes')}</option>
            {types.map((ty) => (
              <option key={ty} value={ty}>
                {eventLabel(t, ty)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="tl-surname">{t('timeline.surname')}</label>
          <select id="tl-surname" value={surname} onChange={(e) => setParam('apelido', e.target.value)}>
            <option value="">{t('timeline.allSurnames')}</option>
            {(surnames.data ?? []).map((s) => (
              <option key={s.surname} value={s.surname}>
                {s.surname} ({s.count})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="check">
            <input type="checkbox" checked={mine} disabled={!home && !mine} onChange={(e) => setParam('meus', e.target.checked ? '1' : null)} />
            {t('timeline.mine')}
          </label>
          {!home && <small className="hint">{t('timeline.mineHelp')}</small>}
        </div>
      </div>

      {base.loading && !base.data && <Skeleton lines={8} label={t('common.loading')} />}
      {base.error && <p className="error">{t('common.error', { msg: base.error.message })}</p>}
      {(surnamePeople.error || ancestors.error) && (
        <p className="error">{t('common.error', { msg: (surnamePeople.error ?? ancestors.error)!.message })}</p>
      )}
      {base.data && (
        <>
          <p className="muted timeline-count" role="status" aria-busy={filtering}>
            {t('timeline.count', { n: rows.length })}
          </p>
          {rows.length === 0 ? (
            <EmptyState icon="calendar" title={base.data.rows.length ? t('timeline.empty') : t('timeline.emptyTree')} />
          ) : (
            <div className="family-timeline" data-testid="family-timeline">
              {groups.map((g, gi) => (
                <section key={`${g.decade ?? 'none'}-${gi}`} className="decade" aria-labelledby={`dec-${gi}`}>
                  <h2 id={`dec-${gi}`} className="decade-head">
                    {g.decade == null ? t('timeline.undated') : t('timeline.decade', { decade: g.decade })}
                  </h2>
                  <ol className="timeline">
                    {g.rows.map((r) => (
                      <li key={r.key}>
                        <span className="tl-date">{r.date ?? '—'}</span>
                        <span className="tl-body">
                          <strong>{eventLabel(t, r.type, r.customType)}</strong>
                          {r.personIds.length > 0 && <> · <People ids={r.personIds} names={names} /></>}
                          {r.place && <span className="muted"> · {r.place}</span>}
                          {r.description && <span className="muted"> — {r.description}</span>}
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          )}
          {paged && (
            <nav className="pager" aria-label={t('timeline.page', { n: current, m: pages })}>
              <button type="button" className="small" disabled={current <= 1} onClick={() => (setPage(current - 1), window.scrollTo?.(0, 0))}>
                ‹ {t('common.prev')}
              </button>
              <span className="muted num">{t('timeline.page', { n: current, m: pages })}</span>
              <button type="button" className="small" disabled={current >= pages} onClick={() => (setPage(current + 1), window.scrollTo?.(0, 0))}>
                {t('common.next')} ›
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}

function People({ ids, names }: { ids: string[]; names: Map<string, PersonSummary> }) {
  const { lang } = useI18n();
  const and = lang === 'pt' ? ' e ' : ' and ';
  return (
    <>
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 && and}
          <Link to={`/people/${id}`}>{names.get(id)?.display_name ?? '?'}</Link>
        </span>
      ))}
    </>
  );
}
