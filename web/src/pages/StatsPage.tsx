import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { StatsDetails } from '../api/types';
import { Icon } from '../components/Icon';
import { PersonChip } from '../components/PersonChip';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import { useAsync } from '../hooks';
import { useI18n } from '../i18n';

/** A round axis maximum (1, 2, 5 × 10^n) at or above `n`. */
export function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 2, 5, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}

/** /estatisticas: the tree in numbers, from GET /api/stats/details. */
export function StatsPage() {
  const { t, lang } = useI18n();
  const res = useAsync(() => api.statsDetails(), []);
  const d = res.data;
  const fmt = (n: number) => n.toLocaleString(lang === 'pt' ? 'pt-PT' : 'en-GB', { maximumFractionDigits: 1 });
  const empty = d && d.by_decade.length === 0 && d.top_surnames.length === 0 && d.oldest_ancestors.length === 0;

  return (
    <div className="stats-page">
      <PageHeader title={t('stats.title')} lede={t('stats.lede')} />
      {res.error && <p className="error">{t('common.error', { msg: res.error.message })}</p>}
      {res.loading && !d && (
        <div className="stats-grid">
          <div className="card wide">
            <Skeleton lines={5} />
          </div>
          <div className="card">
            <Skeleton lines={5} />
          </div>
          <div className="card">
            <Skeleton lines={5} />
          </div>
        </div>
      )}
      {empty && (
        <EmptyState icon="chart" title={t('stats.emptyTitle')}>
          {t('stats.empty')}
        </EmptyState>
      )}
      {d && !empty && (
        <>
          <ul className="stats" aria-label={t('stats.title')}>
            <li className="stat stat-accent" data-testid="stat-lifespan">
              <Icon name="calendar" />
              <span className="stat-value">{d.avg_lifespan == null ? '—' : t('stats.years', { n: fmt(d.avg_lifespan) })}</span>
              <span className="stat-label">{t('stats.avgLifespan')}</span>
            </li>
            <li className="stat" data-testid="stat-generations">
              <Icon name="tree" />
              <span className="stat-value">{fmt(d.max_generations)}</span>
              <span className="stat-label">{t('stats.generations')}</span>
            </li>
            <li>
              <Link className="stat" to="/tarefas" data-testid="stat-tasks">
                <Icon name="tasks" />
                <span className="stat-value">{fmt(d.tasks_open)}</span>
                <span className="stat-label">{t('stats.tasksOpen')}</span>
              </Link>
            </li>
            <li>
              <Link className="stat" to="/tarefas" data-testid="stat-conflicts">
                <Icon name="info" />
                <span className="stat-value">{fmt(d.conflicts_open)}</span>
                <span className="stat-label">{t('stats.conflicts')}</span>
              </Link>
            </li>
          </ul>

          <div className="stats-grid">
            <section className="card wide" aria-labelledby="decade-h">
              <h2 id="decade-h">{t('stats.byDecade')}</h2>
              {d.by_decade.length === 0 ? <p className="muted">{t('stats.noData')}</p> : <DecadeChart rows={d.by_decade} />}
            </section>

            <section className="card" aria-labelledby="surn-h">
              <div className="card-head">
                <h2 id="surn-h">{t('stats.topSurnames')}</h2>
                <Link className="card-link" to="/apelidos">
                  {t('common.seeAll')} →
                </Link>
              </div>
              <Ranked
                testid="top-surnames"
                rows={d.top_surnames.map((s) => ({ key: s.surname, label: s.surname, count: s.count, to: `/pessoas?surname=${encodeURIComponent(s.surname)}` }))}
                fmt={fmt}
              />
            </section>

            <section className="card" aria-labelledby="places-h">
              <h2 id="places-h">{t('stats.topPlaces')}</h2>
              <Ranked
                testid="top-places"
                rows={d.top_places.map((p) => ({ key: p.place, label: p.place, count: p.count, to: `/pessoas?place=${encodeURIComponent(p.place)}` }))}
                fmt={fmt}
              />
            </section>

            <section className="card" aria-labelledby="oldest-h">
              <h2 id="oldest-h">{t('stats.oldest')}</h2>
              {d.oldest_ancestors.length === 0 ? (
                <p className="muted">{t('stats.noData')}</p>
              ) : (
                <ul className="people-ranked">
                  {d.oldest_ancestors.map((p) => (
                    <li key={p.id}>
                      <PersonChip p={p} note={p.birth_place ?? undefined} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card" aria-labelledby="longest-h">
              <h2 id="longest-h">{t('stats.longest')}</h2>
              {d.longest_lived.length === 0 ? (
                <p className="muted">{t('stats.noData')}</p>
              ) : (
                <ul className="people-ranked" data-testid="longest-lived">
                  {d.longest_lived.map((p) => (
                    <li key={p.id}>
                      <PersonChip p={p} />
                      <span className="age">{t('stats.years', { n: p.age })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Ranked({ rows, fmt, testid }: { rows: { key: string; label: string; count: number; to: string }[]; fmt: (n: number) => string; testid: string }) {
  const { t } = useI18n();
  if (rows.length === 0) return <p className="muted">{t('stats.noData')}</p>;
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <ol className="ranked" data-testid={testid}>
      {rows.map((r) => (
        <li key={r.key}>
          <Link to={r.to}>{r.label}</Link>
          <span className="ranked-count">{fmt(r.count)}</span>
          <span className="bar" aria-hidden="true">
            <span style={{ width: `${(r.count / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ol>
  );
}

const H = 220;
const PAD = { top: 12, right: 8, bottom: 28, left: 40 };

/** Grouped bars per decade, drawn by hand; a hidden table carries the same numbers for screen readers. */
function DecadeChart({ rows }: { rows: StatsDetails['by_decade'] }) {
  const { t } = useI18n();
  const sorted = [...rows].sort((a, b) => a.decade - b.decade);
  const max = niceMax(Math.max(...sorted.map((r) => Math.max(r.births, r.deaths)), 1));
  const slot = 34;
  const W = Math.max(560, PAD.left + PAD.right + sorted.length * slot);
  const innerH = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const labelEvery = sorted.length > 24 ? 4 : sorted.length > 12 ? 2 : 1;
  const bw = (slot - 10) / 2;
  const from = sorted[0].decade;
  const to = sorted[sorted.length - 1].decade;

  return (
    <>
      <p className="legend" aria-hidden="true">
        <span>
          <i className="births" />
          {t('stats.births')}
        </span>
        <span>
          <i className="deaths" />
          {t('stats.deaths')}
        </span>
      </p>
      <div className="chart-scroll">
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('stats.chart', { from, to })} style={{ minWidth: Math.min(W, 560) }}>
          <g className="axis">
            {[...new Set(ticks)].map((v) => (
              <g key={v}>
                <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
                <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end">
                  {v}
                </text>
              </g>
            ))}
          </g>
          {sorted.map((r, i) => {
            const x = PAD.left + i * slot + 5;
            return (
              <g key={r.decade}>
                <rect className="bar-births" x={x} y={y(r.births)} width={bw} height={Math.max(0, y(0) - y(r.births))} rx={2}>
                  <title>{`${r.decade}: ${r.births} ${t('stats.births').toLowerCase()}`}</title>
                </rect>
                <rect className="bar-deaths" x={x + bw + 1} y={y(r.deaths)} width={bw} height={Math.max(0, y(0) - y(r.deaths))} rx={2}>
                  <title>{`${r.decade}: ${r.deaths} ${t('stats.deaths').toLowerCase()}`}</title>
                </rect>
                {i % labelEvery === 0 && (
                  <text className="tick" x={x + bw} y={H - 8} textAnchor="middle">
                    {r.decade}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <table className="visually-hidden" data-testid="decade-table">
        <caption>{t('stats.byDecade')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('stats.decade')}</th>
            <th scope="col">{t('stats.births')}</th>
            <th scope="col">{t('stats.deaths')}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.decade}>
              <th scope="row">{r.decade}</th>
              <td>{r.births}</td>
              <td>{r.deaths}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
