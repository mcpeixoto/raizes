import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Kinship, PersonSummary } from '../api/types';
import { personName } from '../format';
import { useI18n } from '../i18n';
import { PersonPicker } from './PersonPicker';

interface Props {
  personId: string;
  personName: string;
  /** Names already known on the page, so the path rarely needs extra requests. */
  known: Record<string, string>;
}

export function KinshipPicker({ personId, personName: aName, known }: Props) {
  const { t, lang } = useI18n();
  const [other, setOther] = useState<PersonSummary | null>(null);
  const [result, setResult] = useState<Kinship | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function pick(p: PersonSummary) {
    setOther(p);
    setResult(null);
    setError(null);
    try {
      const k = await api.kinship(personId, p.id);
      setResult(k);
      const have: Record<string, string> = { ...known, [personId]: aName, [p.id]: p.display_name };
      const missing = k.path.filter((id) => !have[id]);
      const fetched = await Promise.all(
        missing.map((id) =>
          api.getPerson(id).then(
            (d) => [id, personName(d.person)] as const,
            () => [id, '?'] as const,
          ),
        ),
      );
      setNames({ ...have, ...Object.fromEntries(fetched) });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const label = result ? (lang === 'en' ? result.label_en : result.label_pt) : '';
  return (
    <section className="card" aria-labelledby="kinship-h">
      <h2 id="kinship-h">{t('kinship.title')}</h2>
      <PersonPicker label={t('kinship.pick')} onPick={pick} excludeId={personId} />
      {error && <p className="error">{t('common.error', { msg: error })}</p>}
      {other && result && (
        <div className="kinship-result" aria-live="polite">
          {result.kind === 'none' ? (
            <p>{t('kinship.none')}</p>
          ) : (
            <p className="kinship-label">
              {t('kinship.result', { a: aName, b: other.display_name, label })}
            </p>
          )}
          {result.path.length > 1 && (
            <ol className="kinship-path" aria-label={t('kinship.path')}>
              {result.path.map((id) => (
                <li key={id}>
                  <Link to={`/people/${id}`}>{names[id] ?? known[id] ?? '…'}</Link>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
