import { useId, useState, type FormEvent } from 'react';
import type { Person, PersonInput, Sex } from '../api/types';
import { useI18n, type MsgKey } from '../i18n';

interface Props {
  initial?: Partial<Person>;
  /** Short form for adding a relative: names, sex and birth only. */
  compact?: boolean;
  onSubmit: (input: PersonInput) => Promise<void>;
  onCancel: () => void;
}

type TextField = 'given_names' | 'surname' | 'birth_surname' | 'nickname' | 'birth_date' | 'birth_place' | 'death_date' | 'death_place' | 'occupation' | 'bio';

const FULL: TextField[] = ['given_names', 'surname', 'birth_surname', 'nickname', 'birth_date', 'birth_place', 'death_date', 'death_place', 'occupation'];
const COMPACT: TextField[] = ['given_names', 'surname', 'birth_date', 'birth_place'];
const DATES = new Set<TextField>(['birth_date', 'death_date']);

export function PersonForm({ initial = {}, compact, onSubmit, onCancel }: Props) {
  const { t } = useI18n();
  const uid = useId();
  const [values, setValues] = useState<Record<TextField, string>>(() => {
    const v = {} as Record<TextField, string>;
    for (const f of [...FULL, 'bio' as const]) v[f] = (initial[f] as string | null | undefined) ?? '';
    return v;
  });
  const [sex, setSex] = useState<Sex>(initial.sex ?? 'U');
  const [living, setLiving] = useState<string>(initial.is_living == null ? '' : initial.is_living ? '1' : '0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const input: PersonInput = { sex };
    for (const f of compact ? COMPACT : [...FULL, 'bio' as const]) {
      const v = values[f].trim();
      (input as Record<string, unknown>)[f] = v === '' ? null : v;
    }
    if (!compact) input.is_living = living === '' ? null : living === '1';
    try {
      await onSubmit(input);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const fields = compact ? COMPACT : FULL;
  return (
    <form className="form" onSubmit={submit}>
      <div className="form-grid">
        {fields.map((f) => {
          const id = `${uid}-${f}`;
          return (
            <div className="field" key={f}>
              <label htmlFor={id}>{t(`form.${f}` as MsgKey)}</label>
              <input
                id={id}
                value={values[f]}
                onChange={(e) => setValues({ ...values, [f]: e.target.value })}
                aria-describedby={DATES.has(f) ? `${id}-hint` : undefined}
              />
              {DATES.has(f) && (
                <small id={`${id}-hint`} className="hint">
                  {t('form.dateHint')}
                </small>
              )}
            </div>
          );
        })}
        <div className="field">
          <label htmlFor={`${uid}-sex`}>{t('form.sex')}</label>
          <select id={`${uid}-sex`} value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
            {(['M', 'F', 'U'] as const).map((s) => (
              <option key={s} value={s}>
                {t(`form.sex.${s}`)}
              </option>
            ))}
          </select>
        </div>
        {!compact && (
          <div className="field">
            <label htmlFor={`${uid}-living`}>{t('form.is_living')}</label>
            <select id={`${uid}-living`} value={living} onChange={(e) => setLiving(e.target.value)}>
              <option value="">{t('common.unknown')}</option>
              <option value="1">{t('common.yes')}</option>
              <option value="0">{t('common.no')}</option>
            </select>
          </div>
        )}
      </div>
      {!compact && (
        <div className="field">
          <label htmlFor={`${uid}-bio`}>{t('form.bio')}</label>
          <textarea id={`${uid}-bio`} rows={8} value={values.bio} onChange={(e) => setValues({ ...values, bio: e.target.value })} />
        </div>
      )}
      {error && <p className="error">{t('common.error', { msg: error })}</p>}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>
          {t('common.save')}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
