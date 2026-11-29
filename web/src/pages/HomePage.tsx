import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { AuditEntry, PersonSummary, Sex } from '../api/types';
import { canEdit, useAuth } from '../auth';
import { BrandMark, Icon, type IconName } from '../components/Icon';
import { PersonChip } from '../components/PersonChip';
import { EmptyState, Skeleton } from '../components/ui';
import { formatDateTime } from '../format';
import { useAsync } from '../hooks';
import { useI18n, type MsgKey } from '../i18n';

const RECENT = 5;

/** The people most recently edited, newest first, from audit rows (deleted people left out). */
export function recentPeople(entries: AuditEntry[], n = RECENT): { person: PersonSummary; at: string }[] {
  const seen = new Set<string>();
  const out: { person: PersonSummary; at: string }[] = [];
  for (const a of entries) {
    if (a.entity !== 'person' || !a.entity_id || seen.has(a.entity_id)) continue;
    seen.add(a.entity_id);
    if (a.action === 'delete') continue;
    const rec = (a.after ?? a.before) as Record<string, unknown> | null;
    if (!rec || typeof rec !== 'object') continue;
    const name = [rec.given_names, rec.surname].filter((x) => typeof x === 'string' && x).join(' ') || '?';
    const year = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v / 10000) : null);
    out.push({
      at: a.at,
      person: {
        id: a.entity_id,
        display_name: name,
        sex: (rec.sex === 'M' || rec.sex === 'F' ? rec.sex : 'U') as Sex,
        birth_year: year(rec.birth_date_sort),
        death_year: year(rec.death_date_sort),
        birth_place: typeof rec.birth_place === 'string' ? rec.birth_place : null,
        is_living: typeof rec.is_living === 'boolean' ? rec.is_living : null,
        photo_url: null,
      },
    });
    if (out.length >= n) break;
  }
  return out;
}

export function HomePage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const settings = useAsync(() => api.getSettings().catch(() => null), []);
  const stats = useAsync(() => api.stats(), []);
  const tasks = useAsync(() => api.fetchTasks({ status: 'open' }).catch(() => null), []);
  const audit = useAsync(() => api.fetchAudit({ limit: 80, entity: 'person' }), []);
  const details = useAsync(() => api.statsDetails().catch(() => null), []);

  const s = stats.data;
  const title = settings.data?.tree_name?.trim() || t('home.title');
  const tiles: [MsgKey, number | string | undefined, IconName, string][] = [
    ['home.stats.people', s?.people, 'people', '/pessoas'],
    ['home.stats.families', s?.families, 'tree', '/tree'],
    ['home.stats.media', s?.media, 'image', '/gallery'],
    ['home.stats.tasks', tasks.data?.length ?? details.data?.tasks_open, 'tasks', '/tarefas'],
  ];
  const quick: [string, MsgKey, IconName][] = [
    ['/tree', 'nav.tree', 'tree'],
    ['/pessoas', 'nav.people', 'people'],
    ['/apelidos', 'nav.surnames', 'letters'],
    ['/estatisticas', 'nav.stats', 'chart'],
    ['/gallery', 'nav.gallery', 'image'],
    ['/import', 'nav.importExport', 'upload'],
  ];
  const recent = audit.data ? recentPeople(audit.data) : null;
  const empty = s && s.people === 0;

  return (
    <div className="home">
      <section className="home-hero" aria-labelledby="home-h">
        <BrandMark className="hero-art" />
        <p className="eyebrow">{t('home.eyebrow')}</p>
        <h1 id="home-h">{title}</h1>
        <p>{t('home.lede')}</p>
        <div className="actions">
          <Link to="/tree" className="button primary">
            <Icon name="tree" />
            {t('home.toTree')}
          </Link>
          <Link to="/pessoas" className="button">
            <Icon name="people" />
            {t('nav.people')}
          </Link>
        </div>
      </section>

      <ul className="stats" aria-label={t('stats.title')}>
        {tiles.map(([k, v, icon, to]) => (
          <li key={k}>
            <Link to={to} className="stat">
              <Icon name={icon} />
              <span className="stat-value">{v ?? (stats.loading ? '…' : '—')}</span>
              <span className="stat-label">{t(k)}</span>
            </Link>
          </li>
        ))}
      </ul>

      {stats.error && <p className="error">{t('common.error', { msg: stats.error.message })}</p>}

      {empty && (
        <EmptyState
          icon="upload"
          title={t('home.emptyTitle')}
          actions={
            canEdit(user) && (
              <Link className="button primary" to="/import">
                {t('home.emptyAction')}
              </Link>
            )
          }
        >
          {t('home.empty')}
        </EmptyState>
      )}

      {!empty && (
        <div className="home-grid">
          <section className="card" aria-labelledby="continue-h">
            <div className="card-head">
              <h2 id="continue-h">{t('home.continue')}</h2>
              <Link className="card-link" to="/historico">
                {t('nav.history')} →
              </Link>
            </div>
            {audit.loading && !audit.data && <Skeleton lines={4} avatar />}
            {audit.error && <p className="muted">{t('common.error', { msg: audit.error.message })}</p>}
            {recent && recent.length === 0 && <EmptyState compact>{t('home.continue.empty')}</EmptyState>}
            {recent && recent.length > 0 && (
              <ul className="recent-people">
                {recent.map(({ person, at }) => (
                  <li key={person.id}>
                    <PersonChip p={person} note={formatDateTime(at, lang)} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div>
            <section className="card" aria-labelledby="oldest-h">
              <div className="card-head">
                <h2 id="oldest-h">{t('home.oldest')}</h2>
                <Link className="card-link" to="/pessoas?sort=birth">
                  {t('common.seeAll')} →
                </Link>
              </div>
              {details.loading && !details.data && <Skeleton lines={3} avatar />}
              {details.data && details.data.oldest_ancestors.length === 0 && <EmptyState compact>{t('home.oldest.empty')}</EmptyState>}
              {details.data && details.data.oldest_ancestors.length > 0 && (
                <ul className="recent-people">
                  {details.data.oldest_ancestors.slice(0, 5).map((p) => (
                    <li key={p.id}>
                      <PersonChip p={p} note={p.birth_place ?? undefined} />
                    </li>
                  ))}
                </ul>
              )}
              {!details.loading && !details.data && <EmptyState compact>{t('home.oldest.empty')}</EmptyState>}
            </section>

            <section className="card" aria-labelledby="quick-h">
              <h2 id="quick-h">{t('home.quick')}</h2>
              <ul className="quick-links">
                {quick.map(([to, key, icon]) => (
                  <li key={to}>
                    <Link to={to}>
                      <Icon name={icon} />
                      {t(key)}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
