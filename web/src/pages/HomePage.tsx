import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { AuditEntry, PersonSummary } from '../api/types';
import { PersonChip } from '../components/PersonChip';
import { formatDateTime } from '../format';
import { useAsync, useDebounced } from '../hooks';
import { useI18n, type MsgKey } from '../i18n';

export function HomePage() {
  const { t, lang } = useI18n();
  const stats = useAsync(() => api.stats(), []);
  const audit = useAsync(() => api.audit(15), []);
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 200);
  const [results, setResults] = useState<PersonSummary[] | null>(null);

  useEffect(() => {
    if (!dq) {
      setResults(null);
      return;
    }
    let live = true;
    api.listPeople(dq, 12).then(
      (r) => live && setResults(r.items),
      () => live && setResults([]),
    );
    return () => {
      live = false;
    };
  }, [dq]);

  const s = stats.data;
  const cards: [MsgKey, number | string | null][] = s
    ? [
        ['home.stats.people', s.people],
        ['home.stats.families', s.families],
        ['home.stats.media', s.media],
        ['home.stats.sources', s.sources],
        ['home.stats.living', s.living],
        ['home.stats.earliest', s.earliest_year ?? '—'],
      ]
    : [];

  return (
    <div className="home">
      <div className="home-head">
        <h1>{t('home.title')}</h1>
        <Link to="/tree" className="button primary">
          {t('home.toTree')}
        </Link>
      </div>

      {s && (
        <ul className="stats">
          {cards.map(([k, v]) => (
            <li key={k} className="stat">
              <span className="stat-value">{v}</span>
              <span className="stat-label">{t(k)}</span>
            </li>
          ))}
        </ul>
      )}
      {s && s.people === 0 && (
        <p className="card">
          {t('home.empty')} <Link to="/import">{t('nav.import')}</Link>
        </p>
      )}

      <section className="card" aria-labelledby="search-h">
        <h2 id="search-h">
          <label htmlFor="home-search">{t('home.search')}</label>
        </h2>
        <input id="home-search" type="search" className="search-lg" placeholder={t('home.search.placeholder')} value={q} onChange={(e) => setQ(e.target.value)} />
        {results && results.length === 0 && <p className="muted">{t('home.search.empty')}</p>}
        {results && results.length > 0 && (
          <ul className="chip-grid">
            {results.map((p) => (
              <li key={p.id}>
                <PersonChip p={p} note={p.birth_place ?? undefined} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="recent-h">
        <h2 id="recent-h">{t('home.recent')}</h2>
        {audit.data && audit.data.length === 0 && <p className="muted">{t('common.none')}</p>}
        {audit.error && <p className="muted">{t('common.error', { msg: audit.error.message })}</p>}
        <ul className="audit">
          {audit.data?.map((a) => (
            <li key={a.id}>
              <time dateTime={a.at}>{formatDateTime(a.at, lang)}</time>
              <span>
                <span className="muted">{actorLabel(a.actor)}</span> {t(`audit.${a.action}` as MsgKey)} {entityLink(a)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function actorLabel(actor: string): string {
  if (actor.startsWith('import:')) return actor.slice(7);
  if (actor.startsWith('token:')) return 'MCP';
  return actor.replace(/^user:/, '').slice(0, 8);
}

function entityName(a: AuditEntry): string | null {
  const rec = (a.after ?? a.before) as Record<string, unknown> | null;
  if (!rec || typeof rec !== 'object') return null;
  const n = [rec.given_names, rec.surname].filter((x) => typeof x === 'string' && x).join(' ');
  return n || (typeof rec.title === 'string' ? rec.title : null);
}

function entityLink(a: AuditEntry) {
  const name = entityName(a) ?? a.entity;
  if (a.entity === 'person' && a.entity_id && a.action !== 'delete') return <Link to={`/people/${a.entity_id}`}>{name}</Link>;
  return <span>{name}</span>;
}
