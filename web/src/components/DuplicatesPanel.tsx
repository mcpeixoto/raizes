import { useState } from 'react';
import { api } from '../api/client';
import type { PersonDetail, PersonSummary } from '../api/types';
import { personName } from '../format';
import { useAsync } from '../hooks';
import { useI18n, type MsgKey } from '../i18n';
import { Dialog } from './Dialog';
import { PersonChip } from './PersonChip';

/** Lists people the server thinks may be the same as this one; compare side by side and merge into this one. */
export function DuplicatesPanel({ detail, editable, onMerged }: { detail: PersonDetail; editable: boolean; onMerged: () => void }) {
  const { t } = useI18n();
  const id = detail.person.id;
  const dups = useAsync(() => api.fetchDuplicates(id).catch(() => [] as PersonSummary[]), [id, detail.person.updated_at]);
  const [comparing, setComparing] = useState<PersonSummary | null>(null);
  const items = dups.data ?? [];
  if (items.length === 0) return null;
  return (
    <section className="card duplicates" aria-labelledby="dups-h">
      <h2 id="dups-h">{t('dup.title')}</h2>
      <p className="hint">{t('dup.help')}</p>
      <ul className="dup-list">
        {items.map((p) => (
          <li key={p.id}>
            <PersonChip p={p} note={p.birth_place ?? undefined} />
            <button type="button" className="small" aria-label={t('dup.compareWith', { name: p.display_name })} onClick={() => setComparing(p)}>
              {t('dup.compare')}
            </button>
          </li>
        ))}
      </ul>
      {comparing && (
        <CompareDialog
          detail={detail}
          other={comparing}
          editable={editable}
          onClose={() => setComparing(null)}
          onMerged={() => {
            setComparing(null);
            dups.reload();
            onMerged();
          }}
        />
      )}
    </section>
  );
}

type Row = { key: MsgKey; a: string; b: string };

function rows(a: PersonDetail, b: PersonDetail | undefined): Row[] {
  const join = (...xs: (string | null | undefined)[]) => xs.filter(Boolean).join(', ');
  const names = (xs: PersonSummary[]) => xs.map((x) => x.display_name).join(', ');
  const partners = (d: PersonDetail) => names(d.families.flatMap((f) => (f.partner ? [f.partner] : [])));
  const children = (d: PersonDetail) => names(d.families.flatMap((f) => f.children));
  const pick = (d: PersonDetail | undefined, f: (d: PersonDetail) => string) => (d ? f(d) : '…');
  return [
    { key: 'dup.field.name', a: personName(a.person), b: pick(b, (d) => personName(d.person)) },
    { key: 'person.nickname', a: a.person.nickname ?? '', b: pick(b, (d) => d.person.nickname ?? '') },
    { key: 'person.born', a: join(a.person.birth_date, a.person.birth_place), b: pick(b, (d) => join(d.person.birth_date, d.person.birth_place)) },
    { key: 'person.died', a: join(a.person.death_date, a.person.death_place), b: pick(b, (d) => join(d.person.death_date, d.person.death_place)) },
    { key: 'person.birthSurname', a: a.person.birth_surname ?? '', b: pick(b, (d) => d.person.birth_surname ?? '') },
    { key: 'person.occupation', a: a.person.occupation ?? '', b: pick(b, (d) => d.person.occupation ?? '') },
    { key: 'dup.field.parents', a: names(a.parents), b: pick(b, (d) => names(d.parents)) },
    { key: 'dup.field.partners', a: partners(a), b: pick(b, partners) },
    { key: 'dup.field.children', a: children(a), b: pick(b, children) },
  ];
}

function CompareDialog({
  detail,
  other,
  editable,
  onClose,
  onMerged,
}: {
  detail: PersonDetail;
  other: PersonSummary;
  editable: boolean;
  onClose: () => void;
  onMerged: () => void;
}) {
  const { t } = useI18n();
  const res = useAsync(() => api.getPerson(other.id), [other.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = personName(detail.person);
  const otherName = res.data ? personName(res.data.person) : other.display_name;

  async function merge() {
    if (!window.confirm(t('dup.confirm', { other: otherName, name }))) return;
    setBusy(true);
    setError(null);
    try {
      await api.mergePeople(detail.person.id, other.id);
      onMerged();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title={t('dup.dialogTitle')} onClose={onClose} wide>
      {res.error && <p className="error">{t('common.error', { msg: res.error.message })}</p>}
      <table className="compare">
        <thead>
          <tr>
            <th scope="col" />
            <th scope="col">{t('dup.thisOne')}</th>
            <th scope="col">{t('dup.otherOne')}</th>
          </tr>
        </thead>
        <tbody>
          {rows(detail, res.data).map((r) => (
            <tr key={r.key} className={r.a !== r.b && r.b !== '…' ? 'differs' : undefined}>
              <th scope="row">{t(r.key)}</th>
              <td>{r.a || '—'}</td>
              <td>{r.b || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {editable && (
        <>
          <p className="hint">{t('dup.mergeHelp', { other: otherName, name })}</p>
          {error && <p className="error">{t('common.error', { msg: error })}</p>}
          <div className="actions">
            <button type="button" className="primary" disabled={busy || !res.data} onClick={merge}>
              {t('dup.merge')}
            </button>
            <button type="button" onClick={onClose}>
              {t('common.cancel')}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
