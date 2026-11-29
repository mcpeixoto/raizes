// Turns raw audit_log rows into sentences like "Editou Ana Ventoinha: data de nascimento ABT 1893".
import type { AuditEntry, User } from './api/types';
import { eventLabel, type MsgKey, type T } from './i18n';

type Rec = Record<string, unknown>;

const IGNORED = new Set(['id', 'created_at', 'updated_at', 'deleted_at', 'name_norm', 'sha256', 'file_name', 'size', 'mime', 'url']);

const PERSON_FIELDS = new Set([
  'given_names', 'surname', 'birth_surname', 'nickname', 'sex', 'birth_date', 'birth_place', 'death_date', 'death_place',
  'is_living', 'occupation', 'bio',
]);

function asRec(v: unknown): Rec | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

export function fieldLabel(t: T, entity: string, field: string): string {
  if (entity === 'person' && PERSON_FIELDS.has(field)) {
    const s = t(`form.${field}` as MsgKey);
    return s.charAt(0).toLowerCase() + s.slice(1);
  }
  const k = `field.${field}` as MsgKey;
  const s = t(k);
  return s === k ? field.replace(/_/g, ' ') : s;
}

function formatValue(t: T, field: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return t('common.empty');
  if (typeof v === 'boolean') return v ? t('common.yes') : t('common.no');
  if (field === 'sex' && typeof v === 'string') return t(`form.sex.${v}` as MsgKey);
  if (field === 'kind' && typeof v === 'string') return t(`family.kind.${v}` as MsgKey);
  if (field === 'status' && typeof v === 'string') return t(`task.${v}` as MsgKey);
  if (field === 'type' && typeof v === 'string') return eventLabel(t, v);
  if (typeof v === 'string') return v.length > 80 ? `${v.slice(0, 77)}…` : v;
  if (typeof v === 'number') return String(v);
  const json = JSON.stringify(v);
  return json.length > 60 ? `${json.slice(0, 57)}…` : json;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** Fields that differ between before and after, as "label value" pieces. */
export function changes(t: T, a: AuditEntry): string[] {
  const before = asRec(a.before) ?? {};
  const after = asRec(a.after);
  if (!after) return [];
  const out: string[] = [];
  for (const k of Object.keys(after)) {
    if (IGNORED.has(k) || k.endsWith('_sort')) continue;
    if (same(before[k], after[k])) continue;
    out.push(`${fieldLabel(t, a.entity, k)} ${formatValue(t, k, after[k])}`);
  }
  return out;
}

/** A short name for the record the entry is about. */
export function entityName(t: T, entity: string, rec: Rec | null): string {
  if (rec) {
    if (entity === 'person') {
      const n = [str(rec.given_names), str(rec.surname)].filter(Boolean).join(' ');
      if (n) return n;
    }
    if (entity === 'event' && str(rec.type)) return eventLabel(t, rec.type as string, str(rec.custom_type));
    const named = str(rec.title) ?? str(rec.name) ?? str(rec.original_name) ?? str(rec.email);
    if (named) return `«${named}»`;
  }
  const k = `entity.${entity}` as MsgKey;
  const s = t(k);
  return s === k ? entity : s;
}

export function describe(t: T, a: AuditEntry): string {
  if (a.action === 'merge') {
    const b = asRec(a.before);
    const keep = entityName(t, a.entity, asRec(b?.keep));
    const other = entityName(t, a.entity, asRec(b?.other));
    return t('history.merge', { what: t('history.mergeInto', { other, keep }) });
  }
  if (a.action === 'import') {
    const after = asRec(a.after);
    const n = typeof after?.created === 'number' ? ` (${after.created})` : '';
    return t('history.import', { what: `${t('entity.tree')}${n}` });
  }
  const rec = asRec(a.action === 'delete' ? a.before : a.after) ?? asRec(a.before);
  const what = entityName(t, a.entity, rec);
  const verb = t(`history.${a.action}` as MsgKey, { what });
  if (a.action !== 'update') return verb;
  const c = changes(t, a);
  return c.length ? t('history.changes', { what: verb, changes: c.join('; ') }) : verb;
}

/** "você", "token Claude", "importação" or the other user's name. */
export function actorText(
  t: T,
  actor: string,
  me: User | null,
  names: { tokens: Record<string, string>; users: Record<string, string> },
): string {
  if (actor.startsWith('user:')) {
    const id = actor.slice(5);
    if (me && id === me.id) return t('history.actor.you');
    return t('history.actor.user', { name: names.users[id] ?? id.slice(0, 8) });
  }
  if (actor.startsWith('token:')) {
    const id = actor.slice(6);
    return t('history.actor.token', { name: names.tokens[id] ?? id.slice(0, 8) });
  }
  if (actor.startsWith('import')) return t('history.actor.import');
  if (actor.startsWith('invite:')) return t('history.actor.invite');
  return t('history.actor.system');
}

/** Undo is refused server-side for these; don't offer it. */
export function canUndo(a: AuditEntry): boolean {
  return a.action !== 'merge' && a.action !== 'import';
}
