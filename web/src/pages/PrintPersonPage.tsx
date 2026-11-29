import { useEffect, useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { PersonDetail, PersonSummary } from '../api/types';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { Markdown } from '../components/Markdown';
import { EmptyState, PageSkeleton } from '../components/ui';
import { lifeSpan, personName, sortEvents } from '../format';
import { useAsync } from '../hooks';
import { eventLabel, useI18n } from '../i18n';

/** `/people/:id/imprimir`: one person on an A4 sheet. `?auto=1` opens the print dialog once loaded. */
export function PrintPersonPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const res = useAsync(() => api.getPerson(id), [id]);
  if (res.loading && !res.data) return <PageSkeleton />;
  if (res.error)
    return res.error instanceof ApiError && res.error.status === 404 ? (
      <EmptyState icon="user" title={t('person.notFound')} actions={<Link className="button" to="/pessoas">{t('nav.people')}</Link>} />
    ) : (
      <p className="error">{t('common.error', { msg: res.error.message })}</p>
    );
  if (!res.data) return null;
  return <PrintSheet detail={res.data} />;
}

export function PrintSheet({ detail }: { detail: PersonDetail }) {
  const { t, lang } = useI18n();
  const [params] = useSearchParams();
  const auto = params.get('auto') === '1';
  const { person } = detail;
  const name = personName(person);
  const primary = detail.media.find((m) => m.id === person.primary_media_id && m.mime.startsWith('image/')) ?? null;
  const events = useMemo(() => sortEvents(detail.events), [detail.events]);

  useEffect(() => {
    document.title = `${name} · ${t('app.name')}`;
    if (!auto) return;
    // Let the photo and fonts settle before the dialog freezes the page.
    const timer = setTimeout(() => window.print(), 400);
    return () => clearTimeout(timer);
  }, [auto, name, t]);

  const facts: [string, string][] = [];
  const add = (label: string, ...parts: (string | null | undefined)[]) => {
    const v = parts.filter(Boolean).join(', ');
    if (v) facts.push([label, v]);
  };
  add(t('person.born'), person.birth_date, person.birth_place);
  add(t('person.died'), person.death_date, person.death_place);
  add(t('person.birthSurname'), person.birth_surname);
  add(t('person.occupation'), person.occupation);
  if (person.nickname) add(t('form.nickname'), person.nickname);

  const today = new Date().toLocaleDateString(lang === 'pt' ? 'pt-PT' : 'en-GB', { dateStyle: 'long' });

  return (
    <div className="print-page">
      <div className="print-toolbar no-print">
        <Link className="button small" to={`/people/${person.id}`}>
          ‹ {t('print.back')}
        </Link>
        <button type="button" className="small primary" onClick={() => window.print()}>
          <Icon name="print" />
          {t('print.print')}
        </button>
      </div>
      <article className="print-sheet" data-testid="print-sheet">
        <header className="print-head">
          <div className="print-photo">
            {primary ? <img src={primary.url} alt={name} /> : <Avatar name={name} sex={person.sex} size={120} />}
          </div>
          <div>
            <h1>{name}</h1>
            {(person.birth_date_sort || person.death_date_sort) && (
              <p className="print-years">{lifeSpan({ birth_year: yearOf(person.birth_date_sort), death_year: yearOf(person.death_date_sort) })}</p>
            )}
          </div>
        </header>

        {facts.length > 0 && (
          <section aria-labelledby="pf-facts">
            <h2 id="pf-facts">{t('person.facts')}</h2>
            <dl className="facts">
              {facts.map(([k, v]) => (
                <div key={k} className="print-fact">
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <section aria-labelledby="pf-family">
          <h2 id="pf-family">{t('person.family')}</h2>
          <dl className="facts print-family">
            <Names label={t('person.parents')} people={detail.parents} />
            {detail.families.map((f) => (
              <div key={f.family.id} className="print-fact">
                <dt>{t('print.partner')}</dt>
                <dd>
                  {f.partner ? withYears(f.partner) : '—'}
                  {f.family.marriage_date && <span className="muted"> · {t('person.marriedOn', { date: f.family.marriage_date })}</span>}
                  {f.children.length > 0 && (
                    <div className="print-children">
                      {t('person.children')}: {f.children.map(withYears).join('; ')}
                    </div>
                  )}
                </dd>
              </div>
            ))}
            <Names label={t('person.siblings')} people={detail.siblings} />
          </dl>
        </section>

        {events.length > 0 && (
          <section aria-labelledby="pf-timeline">
            <h2 id="pf-timeline">{t('person.timeline')}</h2>
            <table className="print-events">
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <th scope="row">{e.date ?? '—'}</th>
                    <td>
                      <strong>{eventLabel(t, e.type, e.custom_type)}</strong>
                      {e.place && <> · {e.place}</>}
                      {e.description && <span className="muted"> — {e.description}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {person.bio && (
          <section aria-labelledby="pf-bio">
            <h2 id="pf-bio">{t('person.bio')}</h2>
            <Markdown source={person.bio} />
          </section>
        )}

        {detail.citations.length > 0 && (
          <section aria-labelledby="pf-sources">
            <h2 id="pf-sources">{t('person.sources')}</h2>
            <ol className="print-sources">
              {detail.citations.map((c) => (
                <li key={c.id}>
                  <strong>{c.source.title}</strong>
                  {c.source.author && <> — {c.source.author}</>}
                  {c.source.repository && <span className="muted"> · {c.source.repository}</span>}
                  {c.page && <span className="muted">, {c.page}</span>}
                  {c.source.url && <div className="print-url">{c.source.url}</div>}
                </li>
              ))}
            </ol>
          </section>
        )}

        <footer className="print-foot">{t('print.generated', { date: today })}</footer>
      </article>
    </div>
  );
}

function yearOf(sort: number | null): number | null {
  return sort && sort > 0 ? Math.floor(sort / 10000) : null;
}

function withYears(p: PersonSummary): string {
  const y = lifeSpan(p);
  return y ? `${p.display_name} (${y})` : p.display_name;
}

function Names({ label, people }: { label: string; people: PersonSummary[] }) {
  if (people.length === 0) return null;
  return (
    <div className="print-fact">
      <dt>{label}</dt>
      <dd>{people.map(withYears).join('; ')}</dd>
    </div>
  );
}
