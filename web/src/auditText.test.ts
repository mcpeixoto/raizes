import { describe, expect, it } from 'vitest';
import type { AuditEntry } from './api/types';
import { describe as describeEntry } from './auditText';
import { translate, type T } from './i18n';

const t: T = (k, v) => translate('pt', k, v);
const base = { at: '2026-01-01T00:00:00Z', actor: 'user:u1', entity_id: 'x' };

describe('audit sentences', () => {
  it('names a merge with both people', () => {
    const a: AuditEntry = {
      ...base, id: 1, action: 'merge', entity: 'person',
      before: { keep: { given_names: 'Rui', surname: 'Fictício' }, other: { given_names: 'Rui', surname: 'Ficticio' } }, after: null,
    };
    expect(describeEntry(t, a)).toBe('Juntou Rui Ficticio em Rui Fictício');
  });

  it('lists family field changes with readable labels and values', () => {
    const a: AuditEntry = {
      ...base, id: 2, action: 'update', entity: 'family',
      before: { kind: 'unknown', marriage_place: null }, after: { kind: 'married', marriage_place: 'Lugar Inventado', marriage_date_sort: 1 },
    };
    expect(describeEntry(t, a)).toBe('Editou uma família: tipo de união Casados; local do casamento Lugar Inventado');
  });

  it('marks a cleared value as empty', () => {
    const a: AuditEntry = { ...base, id: 3, action: 'update', entity: 'person', before: { given_names: 'Eva', occupation: 'Moleira' }, after: { given_names: 'Eva', occupation: null } };
    expect(describeEntry(t, a)).toBe('Editou Eva: profissão (vazio)');
  });
});
