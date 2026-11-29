import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { SurnameCount } from '../api/types';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import { useAsync } from '../hooks';
import { useI18n } from '../i18n';

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** First letter without accents ("Ávila" → "A"); anything that is not A–Z goes under "#". */
export function letterOf(surname: string): string {
  const c = fold(surname.trim()).charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}

/** Groups surnames by first letter, A–Z then "#", each group sorted alphabetically (accent-insensitive). */
export function groupSurnames(items: SurnameCount[]): { letter: string; items: SurnameCount[] }[] {
  const groups = new Map<string, SurnameCount[]>();
  for (const it of items) {
    if (!it.surname.trim()) continue;
    const l = letterOf(it.surname);
    if (!groups.has(l)) groups.set(l, []);
    groups.get(l)!.push(it);
  }
  const order = [...LETTERS, '#'];
  return order
    .filter((l) => groups.has(l))
    .map((letter) => ({
      letter,
      items: groups.get(letter)!.sort((a, b) => a.surname.localeCompare(b.surname, 'pt', { sensitivity: 'base' })),
    }));
}

/** /apelidos: the surname index with an A–Z jump bar. */
export function SurnamesPage() {
  const { t } = useI18n();
  const res = useAsync(() => api.surnames(), []);
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const items = res.data ?? [];
    const f = fold(q.trim());
    return groupSurnames(f ? items.filter((s) => fold(s.surname).includes(f)) : items);
  }, [res.data, q]);
  const present = new Set(groups.map((g) => g.letter));

  return (
    <div className="surnames-page">
      <PageHeader title={t('surnames.title')} lede={t('surnames.lede')}>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="sn-q" className="visually-hidden">
            {t('surnames.filter')}
          </label>
          <input id="sn-q" type="search" placeholder={t('surnames.filter')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </PageHeader>

      {res.error && <p className="error">{t('common.error', { msg: res.error.message })}</p>}
      {res.loading && !res.data && <Skeleton lines={8} />}
      {res.data && res.data.length === 0 && (
        <EmptyState icon="letters" title={t('surnames.emptyTitle')}>
          {t('surnames.empty')}
        </EmptyState>
      )}
      {res.data && res.data.length > 0 && (
        <>
          <nav className="az" aria-label={t('surnames.jump')}>
            {[...LETTERS, '#'].map((l) =>
              present.has(l) ? (
                <a key={l} href={`#letra-${l === '#' ? 'outros' : l}`}>
                  {l}
                </a>
              ) : (
                <span key={l} aria-hidden="true">
                  {l}
                </span>
              ),
            )}
          </nav>
          <p className="hint">{t('surnames.count', { n: groups.reduce((n, g) => n + g.items.length, 0) })}</p>
          {groups.length === 0 && <EmptyState compact>{t('surnames.noMatch', { q })}</EmptyState>}
          <div className="letter-groups">
          {groups.map((g) => (
            <section key={g.letter} id={`letra-${g.letter === '#' ? 'outros' : g.letter}`} className="letter-group" aria-labelledby={`h-${g.letter}`}>
              <h2 id={`h-${g.letter}`}>{g.letter}</h2>
              <ul className="surname-list">
                {g.items.map((s) => (
                  <li key={s.surname}>
                    <Link to={`/pessoas?surname=${encodeURIComponent(s.surname)}`} aria-label={`${s.surname}, ${t('surnames.people', { n: s.count })}`}>
                      <span>{s.surname}</span>
                      <span className="count">{s.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          </div>
        </>
      )}
    </div>
  );
}
