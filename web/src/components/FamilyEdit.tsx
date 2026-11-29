import { useId, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { Family, FamilyKind } from '../api/types';
import { useI18n, type MsgKey } from '../i18n';

const KINDS: FamilyKind[] = ['married', 'partners', 'unknown'];

/** "Editar casamento": kind, marriage date and place, divorce date of one family. */
export function EditMarriage({
  family,
  partnerName,
  run,
}: {
  family: Family;
  partnerName: string | null;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FamilyKind>(family.kind);
  const [date, setDate] = useState(family.marriage_date ?? '');
  const [place, setPlace] = useState(family.marriage_place ?? '');
  const [divorce, setDivorce] = useState(family.divorce_date ?? '');

  if (!open)
    return (
      <button type="button" className="small" onClick={() => setOpen(true)}>
        {t('family.edit')}
      </button>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    await run(() =>
      api.updateFamily(family.id, {
        kind,
        marriage_date: date.trim() || null,
        marriage_place: place.trim() || null,
        divorce_date: divorce.trim() || null,
      }),
    );
    setOpen(false);
  }

  return (
    <form className="form card inset" onSubmit={submit} aria-label={t('family.edit')}>
      <h3>{partnerName ? t('family.editTitle', { name: partnerName }) : t('family.editTitleAlone')}</h3>
      <div className="field">
        <label htmlFor={`${id}-kind`}>{t('family.kind')}</label>
        <select id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as FamilyKind)}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`family.kind.${k}` as MsgKey)}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-date`}>{t('family.marriage_date')}</label>
        <input id={`${id}-date`} value={date} onChange={(e) => setDate(e.target.value)} aria-describedby={`${id}-hint`} />
        <small id={`${id}-hint`} className="hint">
          {t('form.dateHint')}
        </small>
      </div>
      <div className="field">
        <label htmlFor={`${id}-place`}>{t('family.marriage_place')}</label>
        <input id={`${id}-place`} value={place} onChange={(e) => setPlace(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-div`}>{t('family.divorce_date')}</label>
        <input id={`${id}-div`} value={divorce} onChange={(e) => setDivorce(e.target.value)} />
      </div>
      <div className="actions">
        <button type="submit" className="primary">
          {t('common.save')}
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
