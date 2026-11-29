import { useState } from 'react';
import { api } from '../api/client';
import type { RelationshipType, Sex } from '../api/types';
import { useI18n, type MsgKey } from '../i18n';
import { PersonForm } from './PersonForm';

type Kind = 'father' | 'mother' | 'partner' | 'child';

const KINDS: { kind: Kind; type: RelationshipType; sex: Sex }[] = [
  { kind: 'father', type: 'parent', sex: 'M' },
  { kind: 'mother', type: 'parent', sex: 'F' },
  { kind: 'partner', type: 'partner', sex: 'U' },
  { kind: 'child', type: 'child', sex: 'U' },
];

interface Props {
  personId: string;
  surname: string | null;
  onAdded: () => void;
}

/** Creates a new person, then links them to `personId` through /api/relationships. */
export function AddRelative({ personId, surname, onAdded }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState<(typeof KINDS)[number] | null>(null);
  return (
    <div className="add-relative">
      <span className="muted">{t('relative.add')}:</span>
      {KINDS.map((k) => (
        <button key={k.kind} type="button" className="small" onClick={() => setOpen(k)}>
          + {t(`relative.${k.kind}` as MsgKey)}
        </button>
      ))}
      {open && (
        <div className="card inset">
          <h3>{t('relative.title', { kind: t(`relative.${open.kind}` as MsgKey) })}</h3>
          <PersonForm
            compact
            key={open.kind}
            initial={{ sex: open.sex, surname: open.kind === 'child' || open.kind === 'father' ? surname : null }}
            onCancel={() => setOpen(null)}
            onSubmit={async (input) => {
              const created = await api.createPerson(input);
              await api.addRelationship(personId, created.id, open.type);
              setOpen(null);
              onAdded();
            }}
          />
        </div>
      )}
    </div>
  );
}
