import { useEffect, useId, useState } from 'react';
import { api } from '../api/client';
import type { PersonSummary } from '../api/types';
import { useDebounced } from '../hooks';
import { useI18n } from '../i18n';
import { lifeSpan } from '../format';
import { Avatar } from './Avatar';

interface Props {
  label: string;
  onPick: (p: PersonSummary) => void;
  excludeId?: string;
}

/** Search-as-you-type box over /api/people. */
export function PersonPicker({ label, onPick, excludeId }: Props) {
  const { t } = useI18n();
  const id = useId();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 200);
  const [results, setResults] = useState<PersonSummary[]>([]);
  useEffect(() => {
    if (!dq) {
      setResults([]);
      return;
    }
    let live = true;
    api.listPeople(dq, 8).then(
      (r) => live && setResults(r.items.filter((p) => p.id !== excludeId)),
      () => live && setResults([]),
    );
    return () => {
      live = false;
    };
  }, [dq, excludeId]);
  return (
    <div className="picker">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="search" value={q} placeholder={t('picker.placeholder')} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {results.length > 0 && (
        <ul className="picker-results" role="listbox">
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => {
                  onPick(p);
                  setQ('');
                  setResults([]);
                }}
              >
                <Avatar name={p.display_name} sex={p.sex} url={p.photo_url} size={28} />
                <span>{p.display_name}</span>
                <span className="muted">{lifeSpan(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
