// All persistence for the domain. Every write records an audit_log row.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.js';
import { parseGedcomDate } from './dates.js';
import {
  type FamilyRow, type PersonRow, effectiveLiving, nameNorm, parseJson, summariesByIds, toFamily, toMedia,
  toPerson, toSummary, yearOfSort,
} from './rows.js';
import { searchPersonIds } from './search.js';
import type {
  AuditEntry, ChildRelation, Citation, EventRec, ExternalIds, Family, FamilyKind, Media, Person, PersonDetail,
  PersonInput, PersonSummary, ResearchTask, Role, Source, Stats, TaskStatus, TreeData, User,
} from './types.js';

export class NotFoundError extends Error {
  constructor(entity: string, id: string) {
    super(`${entity} not found: ${id}`);
    this.name = 'NotFoundError';
  }
}

export type AuditAction = AuditEntry['action'];

export interface FamilyInput {
  partner1_id?: string | null;
  partner2_id?: string | null;
  kind?: FamilyKind;
  marriage_date?: string | null;
  marriage_place?: string | null;
  divorce_date?: string | null;
  notes?: string | null;
  external_ids?: ExternalIds;
  children?: { child_id: string; relation?: ChildRelation }[];
}

export type EventInput = Partial<Omit<EventRec, 'id' | 'created_at' | 'updated_at' | 'date_sort'>> & { type?: string };

export interface MediaInput {
  sha256: string;
  file_name: string;
  mime: string;
  size: number;
  original_name?: string | null;
  title?: string | null;
  description?: string | null;
  date?: string | null;
  place?: string | null;
}

export type MediaPatch = Partial<Pick<Media, 'title' | 'description' | 'date' | 'place' | 'original_name'>>;

export interface MediaTarget {
  person_id?: string | null;
  family_id?: string | null;
  event_id?: string | null;
}

export type SourceInput = Partial<Omit<Source, 'id' | 'created_at'>> & { title: string };
export type CitationInput = Partial<Omit<Citation, 'id' | 'created_at'>> & { source_id: string };
export type TaskInput = { title: string; person_id?: string | null; status?: TaskStatus; notes?: string | null };

export interface ApiToken {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export interface Session {
  id: string;
  user_id: string;
  expires_at: string;
}

export const SESSION_DAYS = 30;

const PERSON_FIELDS = [
  'given_names', 'surname', 'birth_surname', 'nickname', 'sex', 'birth_date', 'birth_place', 'death_date',
  'death_place', 'is_living', 'occupation', 'bio', 'external_ids', 'primary_media_id',
] as const;

const FAMILY_FIELDS = [
  'partner1_id', 'partner2_id', 'kind', 'marriage_date', 'marriage_place', 'divorce_date', 'notes', 'external_ids',
] as const;

const EVENT_FIELDS = ['person_id', 'family_id', 'type', 'custom_type', 'date', 'place', 'description', 'notes'] as const;

function now(): string {
  return new Date().toISOString();
}

function newId(): string {
  return randomUUID();
}

function sha256Hex(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

function blank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const N = 16384, r = 8, p = 1;
  const hash = scryptSync(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltHex, hashHex] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hashHex, 'hex');
  const got = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, { N: +n, r: +r, p: +p });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export class Repo {
  constructor(
    readonly db: Db,
    readonly actor: string = 'system',
  ) {}

  /** Same database, different audit actor (e.g. `user:<id>`, `token:<id>`, `import:<file>`). */
  as(actor: string): Repo {
    return new Repo(this.db, actor);
  }

  /** Runs fn in a transaction (nested calls become savepoints). */
  tx<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  // ---------------------------------------------------------------- audit

  private writeAudit(action: AuditAction, entity: string, entityId: string | null, before: unknown, after: unknown): void {
    this.db
      .prepare('INSERT INTO audit_log (at, actor, action, entity, entity_id, before, after) VALUES (?,?,?,?,?,?,?)')
      .run(
        now(), this.actor, action, entity, entityId,
        before === undefined || before === null ? null : JSON.stringify(before),
        after === undefined || after === null ? null : JSON.stringify(after),
      );
  }

  /** Records a free-form audit entry (import uses it for its summary row). */
  logAudit(action: AuditAction, entity: string, entityId: string | null, before: unknown, after: unknown): void {
    this.writeAudit(action, entity, entityId, before, after);
  }

  /** Recent changes, newest first; optionally only those about one entity id. */
  audit(limit = 50, entityId?: string): AuditEntry[] {
    const rows = (
      entityId
        ? this.db.prepare('SELECT * FROM audit_log WHERE entity_id = ? ORDER BY id DESC LIMIT ?').all(entityId, limit)
        : this.db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit)
    ) as (Omit<AuditEntry, 'before' | 'after'> & { before: string | null; after: string | null })[];
    return rows.map((r) => ({ ...r, before: parseJson(r.before, null), after: parseJson(r.after, null) }));
  }

  // ---------------------------------------------------------------- people

  private personRow(id: string, includeDeleted = false): PersonRow | undefined {
    return this.db
      .prepare(`SELECT * FROM person WHERE id = ?${includeDeleted ? '' : ' AND deleted_at IS NULL'}`)
      .get(id) as PersonRow | undefined;
  }

  getPerson(id: string, opts: { includeDeleted?: boolean } = {}): Person | null {
    const r = this.personRow(id, opts.includeDeleted);
    return r ? toPerson(r) : null;
  }

  private requirePerson(id: string): Person {
    const p = this.getPerson(id);
    if (!p) throw new NotFoundError('person', id);
    return p;
  }

  private personColumns(p: Person) {
    const b = parseGedcomDate(p.birth_date);
    const d = parseGedcomDate(p.death_date);
    return {
      given_names: p.given_names, surname: p.surname, birth_surname: p.birth_surname, nickname: p.nickname,
      sex: p.sex, birth_date: p.birth_date, birth_date_sort: b.sort, birth_place: p.birth_place,
      death_date: p.death_date, death_date_sort: d.sort, death_place: p.death_place,
      is_living: p.is_living === null ? null : p.is_living ? 1 : 0,
      occupation: p.occupation, bio: p.bio, external_ids: JSON.stringify(p.external_ids ?? {}),
      primary_media_id: p.primary_media_id, name_norm: nameNorm(p.given_names, p.surname),
    };
  }

  createPerson(input: PersonInput = {}): Person {
    const t = now();
    const p: Person = {
      id: newId(),
      given_names: input.given_names ?? null, surname: input.surname ?? null,
      birth_surname: input.birth_surname ?? null, nickname: input.nickname ?? null,
      sex: input.sex ?? 'U', birth_date: input.birth_date ?? null, birth_date_sort: null,
      birth_place: input.birth_place ?? null, death_date: input.death_date ?? null, death_date_sort: null,
      death_place: input.death_place ?? null, is_living: input.is_living ?? null,
      occupation: input.occupation ?? null, bio: input.bio ?? null, external_ids: { ...(input.external_ids ?? {}) },
      primary_media_id: input.primary_media_id ?? null, created_at: t, updated_at: t,
    };
    const cols = this.personColumns(p);
    return this.tx(() => {
      this.db
        .prepare(
          `INSERT INTO person (id, ${Object.keys(cols).join(', ')}, created_at, updated_at)
           VALUES (@id, ${Object.keys(cols).map((k) => '@' + k).join(', ')}, @created_at, @updated_at)`,
        )
        .run({ id: p.id, ...cols, created_at: t, updated_at: t });
      const out = this.getPerson(p.id)!;
      this.writeAudit('create', 'person', p.id, null, out);
      return out;
    });
  }

  updatePerson(id: string, patch: PersonInput): Person {
    return this.tx(() => {
      const before = this.requirePerson(id);
      const next: Person = { ...before };
      for (const k of PERSON_FIELDS) {
        if (k in patch && (patch as Record<string, unknown>)[k] !== undefined) {
          (next as unknown as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k];
        }
      }
      if (!next.sex) next.sex = 'U';
      if (!next.external_ids) next.external_ids = {};
      const cols = this.personColumns(next);
      const t = now();
      this.db
        .prepare(`UPDATE person SET ${Object.keys(cols).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @t WHERE id = @id`)
        .run({ ...cols, t, id });
      const after = this.getPerson(id)!;
      this.writeAudit('update', 'person', id, before, after);
      return after;
    });
  }

  /** Soft delete: the row stays, hidden from every listing. */
  deletePerson(id: string): void {
    this.tx(() => {
      const before = this.requirePerson(id);
      this.db.prepare('UPDATE person SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), id);
      this.writeAudit('delete', 'person', id, before, null);
    });
  }

  softDeletePerson(id: string): void {
    this.deletePerson(id);
  }

  listPeople(opts: { q?: string; limit?: number; offset?: number } = {}): { items: PersonSummary[]; total: number } {
    const limit = Math.max(0, Math.min(opts.limit ?? 50, 1000));
    const offset = Math.max(0, opts.offset ?? 0);
    if (opts.q && opts.q.trim()) {
      const ids = searchPersonIds(this.db, opts.q);
      return { items: summariesByIds(this.db, ids.slice(offset, offset + limit)), total: ids.length };
    }
    const total = (this.db.prepare('SELECT COUNT(*) AS n FROM person WHERE deleted_at IS NULL').get() as { n: number }).n;
    const ids = (
      this.db
        .prepare(
          `SELECT id FROM person WHERE deleted_at IS NULL
           ORDER BY surname COLLATE NOCASE, given_names COLLATE NOCASE, birth_date_sort LIMIT ? OFFSET ?`,
        )
        .all(limit, offset) as { id: string }[]
    ).map((r) => r.id);
    return { items: summariesByIds(this.db, ids), total };
  }

  summary(id: string): PersonSummary | null {
    return summariesByIds(this.db, [id])[0] ?? null;
  }

  summaries(ids: readonly string[]): PersonSummary[] {
    return summariesByIds(this.db, ids);
  }

  /** Ids of every non-deleted person. */
  allPersonIds(): string[] {
    return (this.db.prepare('SELECT id FROM person WHERE deleted_at IS NULL ORDER BY created_at, rowid').all() as { id: string }[]).map(
      (r) => r.id,
    );
  }

  // ---------------------------------------------------------------- families

  private familyRow(id: string, includeDeleted = false): FamilyRow | undefined {
    return this.db
      .prepare(`SELECT * FROM family WHERE id = ?${includeDeleted ? '' : ' AND deleted_at IS NULL'}`)
      .get(id) as FamilyRow | undefined;
  }

  private familyChildren(id: string): Family['children'] {
    return this.db
      .prepare(
        `SELECT fc.child_id, fc.relation, fc.sort_order FROM family_child fc
         JOIN person p ON p.id = fc.child_id AND p.deleted_at IS NULL
         WHERE fc.family_id = ? ORDER BY fc.sort_order, p.birth_date_sort`,
      )
      .all(id) as Family['children'];
  }

  getFamily(id: string): Family | null {
    const r = this.familyRow(id);
    return r ? toFamily(r, this.familyChildren(id)) : null;
  }

  private requireFamily(id: string): Family {
    const f = this.getFamily(id);
    if (!f) throw new NotFoundError('family', id);
    return f;
  }

  /** Non-deleted families where the person is a partner. */
  familiesAsPartner(personId: string): Family[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM family WHERE deleted_at IS NULL AND (partner1_id = ? OR partner2_id = ?)
         ORDER BY marriage_date_sort, created_at`,
      )
      .all(personId, personId) as FamilyRow[];
    return rows.map((r) => toFamily(r, this.familyChildren(r.id)));
  }

  /** Non-deleted families where the person is a child, with the relation. */
  familiesAsChild(personId: string): { family: Family; relation: ChildRelation }[] {
    const rows = this.db
      .prepare(
        `SELECT f.*, fc.relation AS child_relation FROM family f JOIN family_child fc ON fc.family_id = f.id
         WHERE f.deleted_at IS NULL AND fc.child_id = ? ORDER BY f.created_at`,
      )
      .all(personId) as (FamilyRow & { child_relation: ChildRelation })[];
    return rows.map((r) => ({ family: toFamily(r, this.familyChildren(r.id)), relation: r.child_relation }));
  }

  listFamilies(): Family[] {
    const rows = this.db.prepare('SELECT * FROM family WHERE deleted_at IS NULL ORDER BY created_at, rowid').all() as FamilyRow[];
    return rows.map((r) => toFamily(r, this.familyChildren(r.id)));
  }

  createFamily(input: FamilyInput = {}): Family {
    return this.tx(() => {
      for (const pid of [input.partner1_id, input.partner2_id]) if (pid) this.requirePerson(pid);
      if (input.partner1_id && input.partner1_id === input.partner2_id) throw new Error('partners must differ');
      const id = newId();
      const t = now();
      this.db
        .prepare(
          `INSERT INTO family (id, partner1_id, partner2_id, kind, marriage_date, marriage_date_sort, marriage_place,
             divorce_date, notes, external_ids, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          id, input.partner1_id ?? null, input.partner2_id ?? null, input.kind ?? 'unknown', input.marriage_date ?? null,
          parseGedcomDate(input.marriage_date).sort, input.marriage_place ?? null, input.divorce_date ?? null,
          input.notes ?? null, JSON.stringify(input.external_ids ?? {}), t, t,
        );
      for (const c of input.children ?? []) this.insertChild(id, c.child_id, c.relation ?? 'birth');
      const out = this.getFamily(id)!;
      this.writeAudit('create', 'family', id, null, out);
      return out;
    });
  }

  updateFamily(id: string, patch: Partial<Omit<FamilyInput, 'children'>>): Family {
    return this.tx(() => {
      const before = this.requireFamily(id);
      const next: Record<string, unknown> = { ...before };
      for (const k of FAMILY_FIELDS) if (k in patch && patch[k] !== undefined) next[k] = patch[k];
      for (const k of ['partner1_id', 'partner2_id'] as const) {
        const pid = next[k] as string | null;
        if (pid && pid !== before[k]) this.requirePerson(pid);
      }
      if (next.partner1_id && next.partner1_id === next.partner2_id) throw new Error('partners must differ');
      this.db
        .prepare(
          `UPDATE family SET partner1_id=@partner1_id, partner2_id=@partner2_id, kind=@kind, marriage_date=@marriage_date,
             marriage_date_sort=@mds, marriage_place=@marriage_place, divorce_date=@divorce_date, notes=@notes,
             external_ids=@ext, updated_at=@t WHERE id=@id`,
        )
        .run({
          partner1_id: next.partner1_id ?? null, partner2_id: next.partner2_id ?? null, kind: next.kind ?? 'unknown',
          marriage_date: next.marriage_date ?? null, mds: parseGedcomDate(next.marriage_date as string | null).sort,
          marriage_place: next.marriage_place ?? null, divorce_date: next.divorce_date ?? null, notes: next.notes ?? null,
          ext: JSON.stringify(next.external_ids ?? {}), t: now(), id,
        });
      const after = this.getFamily(id)!;
      this.writeAudit('update', 'family', id, before, after);
      return after;
    });
  }

  /** Soft delete. */
  deleteFamily(id: string): void {
    this.tx(() => {
      const before = this.requireFamily(id);
      this.db.prepare('UPDATE family SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), id);
      this.writeAudit('delete', 'family', id, before, null);
    });
  }

  private insertChild(familyId: string, childId: string, relation: ChildRelation): boolean {
    this.requirePerson(childId);
    const f = this.familyRow(familyId);
    if (!f) throw new NotFoundError('family', familyId);
    if (f.partner1_id === childId || f.partner2_id === childId) throw new Error('a partner cannot be a child of the same family');
    const max = (this.db.prepare('SELECT MAX(sort_order) AS m FROM family_child WHERE family_id = ?').get(familyId) as { m: number | null }).m;
    const res = this.db
      .prepare('INSERT OR IGNORE INTO family_child (family_id, child_id, relation, sort_order) VALUES (?,?,?,?)')
      .run(familyId, childId, relation, (max ?? -1) + 1);
    return res.changes > 0;
  }

  addChild(familyId: string, childId: string, relation: ChildRelation = 'birth'): Family {
    return this.tx(() => {
      const before = this.requireFamily(familyId);
      const existing = before.children.find((c) => c.child_id === childId);
      if (existing) {
        if (existing.relation !== relation) {
          this.db.prepare('UPDATE family_child SET relation = ? WHERE family_id = ? AND child_id = ?').run(relation, familyId, childId);
        } else return before;
      } else this.insertChild(familyId, childId, relation);
      this.db.prepare('UPDATE family SET updated_at = ? WHERE id = ?').run(now(), familyId);
      const after = this.getFamily(familyId)!;
      this.writeAudit('update', 'family', familyId, before, after);
      return after;
    });
  }

  removeChild(familyId: string, childId: string): Family {
    return this.tx(() => {
      const before = this.requireFamily(familyId);
      this.db.prepare('DELETE FROM family_child WHERE family_id = ? AND child_id = ?').run(familyId, childId);
      this.db.prepare('UPDATE family SET updated_at = ? WHERE id = ?').run(now(), familyId);
      const after = this.getFamily(familyId)!;
      this.writeAudit('update', 'family', familyId, before, after);
      return after;
    });
  }

  /**
   * Convenience: records that `relativeId` is the person's parent, child or partner, reusing a
   * family with a free partner slot when there is one. Returns the family that holds the link.
   */
  addRelationship(personId: string, relativeId: string, type: 'parent' | 'child' | 'partner', relation: ChildRelation = 'birth'): Family {
    if (personId === relativeId) throw new Error('a person cannot be related to themselves');
    return this.tx(() => {
      this.requirePerson(personId);
      this.requirePerson(relativeId);
      if (type === 'parent') return this.linkParentChild(relativeId, personId, relation);
      if (type === 'child') return this.linkParentChild(personId, relativeId, relation);
      // partner
      const both = this.familiesAsPartner(personId).find(
        (f) => f.partner1_id === relativeId || f.partner2_id === relativeId,
      );
      if (both) return both;
      const own = this.familiesAsPartner(personId).find((f) => !f.partner1_id || !f.partner2_id);
      if (own) return this.fillSlot(own, relativeId);
      const theirs = this.familiesAsPartner(relativeId).find((f) => !f.partner1_id || !f.partner2_id);
      if (theirs) return this.fillSlot(theirs, personId);
      return this.createFamily(this.orderPartners(personId, relativeId));
    });
  }

  private orderPartners(a: string, b: string): { partner1_id: string; partner2_id: string } {
    // Conventionally partner1 = husband in GEDCOM terms; put a woman second when we can tell.
    const pa = this.getPerson(a)!;
    const pb = this.getPerson(b)!;
    return pa.sex === 'F' && pb.sex !== 'F' ? { partner1_id: b, partner2_id: a } : { partner1_id: a, partner2_id: b };
  }

  private fillSlot(f: Family, personId: string): Family {
    const existing = f.partner1_id ?? f.partner2_id;
    if (!existing) return this.updateFamily(f.id, { partner1_id: personId });
    // partner1 is the man when the sexes say so (GEDCOM HUSB/WIFE order)
    const pair = this.orderPartners(existing, personId);
    return this.updateFamily(f.id, pair);
  }

  private linkParentChild(parentId: string, childId: string, relation: ChildRelation): Family {
    const childFams = this.familiesAsChild(childId).map((x) => x.family);
    const already = childFams.find((f) => f.partner1_id === parentId || f.partner2_id === parentId);
    if (already) return already;
    // The child's existing family with an empty parent slot.
    const open = childFams.find((f) => !f.partner1_id || !f.partner2_id);
    if (open) return this.fillSlot(open, parentId);
    // A family of the parent that the child can join: a single-parent family first, else the only one.
    const parentFams = this.familiesAsPartner(parentId);
    const single = parentFams.find((f) => !f.partner1_id || !f.partner2_id);
    const target = single ?? (parentFams.length === 1 ? parentFams[0] : undefined);
    if (target) return this.addChild(target.id, childId, relation);
    return this.createFamily({ partner1_id: parentId, children: [{ child_id: childId, relation }] });
  }

  /**
   * Undoes a parent/child or partner link between two people, keeping every other link.
   * Returns how many links were removed.
   */
  removeRelationship(personId: string, relativeId: string): number {
    return this.tx(() => {
      let n = 0;
      for (const [parent, child] of [[personId, relativeId], [relativeId, personId]] as const) {
        for (const f of this.familiesAsPartner(parent)) {
          const link = f.children.find((c) => c.child_id === child);
          if (!link) continue;
          this.removeChild(f.id, child);
          n++;
          // The child keeps the family's other parent, through a single-parent family.
          const otherParent = f.partner1_id === parent ? f.partner2_id : f.partner1_id;
          if (otherParent) {
            const single = this.familiesAsPartner(otherParent).find((g) => !g.partner1_id || !g.partner2_id);
            if (single) this.addChild(single.id, child, link.relation);
            else this.createFamily({ partner1_id: otherParent, children: [{ child_id: child, relation: link.relation }] });
          }
        }
      }
      for (const f of this.familiesAsPartner(personId)) {
        if (f.partner1_id === relativeId) (this.updateFamily(f.id, { partner1_id: null }), n++);
        else if (f.partner2_id === relativeId) (this.updateFamily(f.id, { partner2_id: null }), n++);
      }
      return n;
    });
  }

  // ---------------------------------------------------------------- events

  getEvent(id: string): EventRec | null {
    return (this.db.prepare('SELECT * FROM event WHERE id = ?').get(id) as EventRec | undefined) ?? null;
  }

  listEvents(filter: { person_id?: string; family_id?: string }): EventRec[] {
    if (filter.person_id) {
      return this.db.prepare('SELECT * FROM event WHERE person_id = ? ORDER BY date_sort IS NULL, date_sort, created_at').all(filter.person_id) as EventRec[];
    }
    if (filter.family_id) {
      return this.db.prepare('SELECT * FROM event WHERE family_id = ? ORDER BY date_sort IS NULL, date_sort, created_at').all(filter.family_id) as EventRec[];
    }
    return this.db.prepare('SELECT * FROM event ORDER BY date_sort IS NULL, date_sort, created_at').all() as EventRec[];
  }

  createEvent(input: EventInput): EventRec {
    if (!input.type) throw new Error('event type is required');
    if (!input.person_id && !input.family_id) throw new Error('event needs person_id or family_id');
    return this.tx(() => {
      if (input.person_id) this.requirePerson(input.person_id);
      if (input.family_id) this.requireFamily(input.family_id);
      const id = newId();
      const t = now();
      this.db
        .prepare(
          `INSERT INTO event (id, person_id, family_id, type, custom_type, date, date_sort, place, description, notes, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          id, input.person_id ?? null, input.family_id ?? null, input.type!.toUpperCase(), input.custom_type ?? null,
          input.date ?? null, parseGedcomDate(input.date).sort, input.place ?? null, input.description ?? null,
          input.notes ?? null, t, t,
        );
      const out = this.getEvent(id)!;
      this.writeAudit('create', 'event', id, null, out);
      return out;
    });
  }

  updateEvent(id: string, patch: EventInput): EventRec {
    return this.tx(() => {
      const before = this.getEvent(id);
      if (!before) throw new NotFoundError('event', id);
      const next: Record<string, unknown> = { ...before };
      for (const k of EVENT_FIELDS) if (k in patch && patch[k] !== undefined) next[k] = patch[k];
      this.db
        .prepare(
          `UPDATE event SET person_id=@person_id, family_id=@family_id, type=@type, custom_type=@custom_type, date=@date,
             date_sort=@ds, place=@place, description=@description, notes=@notes, updated_at=@t WHERE id=@id`,
        )
        .run({
          person_id: next.person_id ?? null, family_id: next.family_id ?? null, type: String(next.type).toUpperCase(),
          custom_type: next.custom_type ?? null, date: next.date ?? null, ds: parseGedcomDate(next.date as string | null).sort,
          place: next.place ?? null, description: next.description ?? null, notes: next.notes ?? null, t: now(), id,
        });
      const after = this.getEvent(id)!;
      this.writeAudit('update', 'event', id, before, after);
      return after;
    });
  }

  deleteEvent(id: string): void {
    this.tx(() => {
      const before = this.getEvent(id);
      if (!before) throw new NotFoundError('event', id);
      this.db.prepare('DELETE FROM media_link WHERE event_id = ?').run(id);
      this.db.prepare('DELETE FROM citation WHERE event_id = ?').run(id);
      this.db.prepare('DELETE FROM event WHERE id = ?').run(id);
      this.writeAudit('delete', 'event', id, before, null);
    });
  }

  // ---------------------------------------------------------------- media

  getMedia(id: string): Media | null {
    const r = this.db.prepare('SELECT * FROM media WHERE id = ?').get(id) as Omit<Media, 'url'> | undefined;
    return r ? toMedia(r) : null;
  }

  getMediaBySha(sha256: string): Media | null {
    const r = this.db.prepare('SELECT * FROM media WHERE sha256 = ?').get(sha256) as Omit<Media, 'url'> | undefined;
    return r ? toMedia(r) : null;
  }

  /** Creates the media row; if the same content (sha256) exists, returns the existing row instead. */
  createMedia(input: MediaInput): Media {
    return this.tx(() => {
      const existing = this.getMediaBySha(input.sha256);
      if (existing) return existing;
      const id = newId();
      this.db
        .prepare(
          `INSERT INTO media (id, sha256, file_name, original_name, mime, size, title, description, date, date_sort, place, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          id, input.sha256, input.file_name, input.original_name ?? null, input.mime, input.size, input.title ?? null,
          input.description ?? null, input.date ?? null, parseGedcomDate(input.date).sort, input.place ?? null, now(),
        );
      const out = this.getMedia(id)!;
      this.writeAudit('create', 'media', id, null, out);
      return out;
    });
  }

  updateMedia(id: string, patch: MediaPatch): Media {
    return this.tx(() => {
      const before = this.getMedia(id);
      if (!before) throw new NotFoundError('media', id);
      const n = { ...before, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
      this.db
        .prepare('UPDATE media SET title=?, description=?, date=?, date_sort=?, place=?, original_name=? WHERE id=?')
        .run(n.title, n.description, n.date, parseGedcomDate(n.date).sort, n.place, n.original_name, id);
      const after = this.getMedia(id)!;
      this.writeAudit('update', 'media', id, before, after);
      return after;
    });
  }

  /** Deletes the media row and its links. Returns the deleted row so the caller can remove the file. */
  deleteMedia(id: string): Media {
    return this.tx(() => {
      const before = this.getMedia(id);
      if (!before) throw new NotFoundError('media', id);
      this.db.prepare('UPDATE person SET primary_media_id = NULL WHERE primary_media_id = ?').run(id);
      this.db.prepare('DELETE FROM media_link WHERE media_id = ?').run(id);
      this.db.prepare('DELETE FROM media WHERE id = ?').run(id);
      this.writeAudit('delete', 'media', id, before, null);
      return before;
    });
  }

  listMedia(filter: MediaTarget = {}): Media[] {
    let rows: Omit<Media, 'url'>[];
    const col = filter.person_id ? 'person_id' : filter.family_id ? 'family_id' : filter.event_id ? 'event_id' : null;
    if (col) {
      const v = filter.person_id ?? filter.family_id ?? filter.event_id;
      rows = this.db
        .prepare(
          `SELECT m.* FROM media m WHERE m.id IN (SELECT media_id FROM media_link WHERE ${col} = ?)
           ORDER BY m.date_sort IS NULL, m.date_sort, m.created_at`,
        )
        .all(v) as Omit<Media, 'url'>[];
    } else {
      rows = this.db.prepare('SELECT * FROM media ORDER BY created_at DESC').all() as Omit<Media, 'url'>[];
    }
    return rows.map(toMedia);
  }

  mediaLinks(mediaId: string): { media_id: string; person_id: string | null; family_id: string | null; event_id: string | null; is_primary: boolean }[] {
    const rows = this.db.prepare('SELECT * FROM media_link WHERE media_id = ?').all(mediaId) as {
      media_id: string; person_id: string | null; family_id: string | null; event_id: string | null; is_primary: number;
    }[];
    return rows.map((r) => ({ media_id: r.media_id, person_id: r.person_id, family_id: r.family_id, event_id: r.event_id, is_primary: r.is_primary === 1 }));
  }

  linkMedia(mediaId: string, target: MediaTarget, opts: { is_primary?: boolean; crop?: unknown } = {}): void {
    const keys = (['person_id', 'family_id', 'event_id'] as const).filter((k) => target[k]);
    if (keys.length !== 1) throw new Error('link exactly one of person_id, family_id, event_id');
    const k = keys[0]!;
    const v = target[k]!;
    this.tx(() => {
      if (!this.getMedia(mediaId)) throw new NotFoundError('media', mediaId);
      if (k === 'person_id') this.requirePerson(v);
      if (k === 'family_id') this.requireFamily(v);
      if (k === 'event_id' && !this.getEvent(v)) throw new NotFoundError('event', v);
      const exists = this.db.prepare(`SELECT 1 FROM media_link WHERE media_id = ? AND ${k} = ?`).get(mediaId, v);
      if (!exists) {
        this.db
          .prepare(`INSERT INTO media_link (media_id, ${k}, is_primary, crop) VALUES (?,?,0,?)`)
          .run(mediaId, v, opts.crop === undefined ? null : JSON.stringify(opts.crop));
        this.writeAudit('create', 'media_link', mediaId, null, { media_id: mediaId, [k]: v });
      }
      if (opts.is_primary && k === 'person_id') this.setPrimaryMedia(v, mediaId);
    });
  }

  /** Removes links of a media item: to the given target, or every link when no target is given. */
  unlinkMedia(mediaId: string, target: MediaTarget = {}): number {
    return this.tx(() => {
      const before = this.mediaLinks(mediaId);
      let res;
      if (target.person_id) res = this.db.prepare('DELETE FROM media_link WHERE media_id = ? AND person_id = ?').run(mediaId, target.person_id);
      else if (target.family_id) res = this.db.prepare('DELETE FROM media_link WHERE media_id = ? AND family_id = ?').run(mediaId, target.family_id);
      else if (target.event_id) res = this.db.prepare('DELETE FROM media_link WHERE media_id = ? AND event_id = ?').run(mediaId, target.event_id);
      else res = this.db.prepare('DELETE FROM media_link WHERE media_id = ?').run(mediaId);
      if (target.person_id) {
        this.db.prepare('UPDATE person SET primary_media_id = NULL WHERE id = ? AND primary_media_id = ?').run(target.person_id, mediaId);
      } else if (!target.family_id && !target.event_id) {
        this.db.prepare('UPDATE person SET primary_media_id = NULL WHERE primary_media_id = ?').run(mediaId);
      }
      if (res.changes > 0) this.writeAudit('delete', 'media_link', mediaId, before, this.mediaLinks(mediaId));
      return res.changes;
    });
  }

  /** Makes mediaId the person's primary photo (linking it if needed). */
  setPrimaryMedia(personId: string, mediaId: string): Person {
    return this.tx(() => {
      const before = this.requirePerson(personId);
      if (!this.getMedia(mediaId)) throw new NotFoundError('media', mediaId);
      if (!this.db.prepare('SELECT 1 FROM media_link WHERE media_id = ? AND person_id = ?').get(mediaId, personId)) {
        this.db.prepare('INSERT INTO media_link (media_id, person_id, is_primary) VALUES (?,?,0)').run(mediaId, personId);
      }
      this.db.prepare('UPDATE media_link SET is_primary = (media_id = ?) WHERE person_id = ?').run(mediaId, personId);
      this.db.prepare('UPDATE person SET primary_media_id = ?, updated_at = ? WHERE id = ?').run(mediaId, now(), personId);
      const after = this.getPerson(personId)!;
      this.writeAudit('update', 'person', personId, before, after);
      return after;
    });
  }

  // ---------------------------------------------------------------- sources & citations

  getSource(id: string): Source | null {
    return (this.db.prepare('SELECT * FROM source WHERE id = ?').get(id) as Source | undefined) ?? null;
  }

  listSources(): Source[] {
    return this.db.prepare('SELECT * FROM source ORDER BY title COLLATE NOCASE').all() as Source[];
  }

  findSourceByTitle(title: string): Source | null {
    return (this.db.prepare('SELECT * FROM source WHERE title = ? COLLATE NOCASE ORDER BY created_at LIMIT 1').get(title) as Source | undefined) ?? null;
  }

  createSource(input: SourceInput): Source {
    if (blank(input.title)) throw new Error('source title is required');
    return this.tx(() => {
      const id = newId();
      this.db
        .prepare('INSERT INTO source (id, title, author, publication, repository, url, notes, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(id, input.title, input.author ?? null, input.publication ?? null, input.repository ?? null, input.url ?? null, input.notes ?? null, now());
      const out = this.getSource(id)!;
      this.writeAudit('create', 'source', id, null, out);
      return out;
    });
  }

  updateSource(id: string, patch: Partial<SourceInput>): Source {
    return this.tx(() => {
      const before = this.getSource(id);
      if (!before) throw new NotFoundError('source', id);
      const n = { ...before, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as Source;
      this.db
        .prepare('UPDATE source SET title=?, author=?, publication=?, repository=?, url=?, notes=? WHERE id=?')
        .run(n.title, n.author, n.publication, n.repository, n.url, n.notes, id);
      const after = this.getSource(id)!;
      this.writeAudit('update', 'source', id, before, after);
      return after;
    });
  }

  getCitation(id: string): Citation | null {
    return (this.db.prepare('SELECT * FROM citation WHERE id = ?').get(id) as Citation | undefined) ?? null;
  }

  createCitation(input: CitationInput): Citation {
    return this.tx(() => {
      if (!this.getSource(input.source_id)) throw new NotFoundError('source', input.source_id);
      if (input.person_id) this.requirePerson(input.person_id);
      if (input.family_id) this.requireFamily(input.family_id);
      if (input.event_id && !this.getEvent(input.event_id)) throw new NotFoundError('event', input.event_id);
      const q = input.quality;
      if (q !== null && q !== undefined && (q < 0 || q > 3)) throw new Error('quality must be 0-3');
      const id = newId();
      this.db
        .prepare('INSERT INTO citation (id, source_id, person_id, family_id, event_id, page, quality, text, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(id, input.source_id, input.person_id ?? null, input.family_id ?? null, input.event_id ?? null, input.page ?? null, q ?? null, input.text ?? null, now());
      const out = this.getCitation(id)!;
      this.writeAudit('create', 'citation', id, null, out);
      return out;
    });
  }

  deleteCitation(id: string): void {
    this.tx(() => {
      const before = this.getCitation(id);
      if (!before) throw new NotFoundError('citation', id);
      this.db.prepare('DELETE FROM citation WHERE id = ?').run(id);
      this.writeAudit('delete', 'citation', id, before, null);
    });
  }

  listCitations(filter: { person_id?: string; family_id?: string; event_id?: string; source_id?: string } = {}): Citation[] {
    const entries = Object.entries(filter).filter(([, v]) => v);
    const where = entries.map(([k]) => `${k} = ?`).join(' AND ');
    return this.db
      .prepare(`SELECT * FROM citation${where ? ' WHERE ' + where : ''} ORDER BY created_at, rowid`)
      .all(...entries.map(([, v]) => v)) as Citation[];
  }

  // ---------------------------------------------------------------- research tasks

  getTask(id: string): ResearchTask | null {
    return (this.db.prepare('SELECT * FROM research_task WHERE id = ?').get(id) as ResearchTask | undefined) ?? null;
  }

  listTasks(filter: { person_id?: string; status?: TaskStatus } = {}): ResearchTask[] {
    const entries = Object.entries(filter).filter(([, v]) => v);
    const where = entries.map(([k]) => `${k} = ?`).join(' AND ');
    return this.db
      .prepare(`SELECT * FROM research_task${where ? ' WHERE ' + where : ''} ORDER BY status = 'done', updated_at DESC`)
      .all(...entries.map(([, v]) => v)) as ResearchTask[];
  }

  createTask(input: TaskInput): ResearchTask {
    if (blank(input.title)) throw new Error('task title is required');
    return this.tx(() => {
      if (input.person_id) this.requirePerson(input.person_id);
      const id = newId();
      const t = now();
      this.db
        .prepare('INSERT INTO research_task (id, person_id, title, status, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
        .run(id, input.person_id ?? null, input.title, input.status ?? 'open', input.notes ?? null, t, t);
      const out = this.getTask(id)!;
      this.writeAudit('create', 'research_task', id, null, out);
      return out;
    });
  }

  updateTask(id: string, patch: Partial<TaskInput>): ResearchTask {
    return this.tx(() => {
      const before = this.getTask(id);
      if (!before) throw new NotFoundError('research_task', id);
      const n = { ...before, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as ResearchTask;
      this.db
        .prepare('UPDATE research_task SET person_id=?, title=?, status=?, notes=?, updated_at=? WHERE id=?')
        .run(n.person_id, n.title, n.status, n.notes, now(), id);
      const after = this.getTask(id)!;
      this.writeAudit('update', 'research_task', id, before, after);
      return after;
    });
  }

  // ---------------------------------------------------------------- read models

  /** Parent ids (any child relation) of a person. */
  parentIds(personId: string): string[] {
    const out = new Set<string>();
    for (const { family } of this.familiesAsChild(personId)) {
      for (const p of [family.partner1_id, family.partner2_id]) if (p && this.getPerson(p)) out.add(p);
    }
    return [...out];
  }

  getDetail(id: string): PersonDetail | null {
    const person = this.getPerson(id);
    if (!person) return null;
    const parents = this.summaries(this.parentIds(id));

    const families = this.familiesAsPartner(id).map((family) => {
      const partnerId = family.partner1_id === id ? family.partner2_id : family.partner1_id;
      return {
        family,
        partner: partnerId ? this.summary(partnerId) : null,
        children: this.summaries(family.children.map((c) => c.child_id)),
      };
    });

    const myParents = new Set(this.parentIds(id));
    const siblingIds: string[] = [];
    const seen = new Set<string>([id]);
    for (const pid of myParents) {
      for (const f of this.familiesAsPartner(pid)) {
        for (const c of f.children) if (!seen.has(c.child_id)) (seen.add(c.child_id), siblingIds.push(c.child_id));
      }
    }
    const siblings = this.summaries(siblingIds).map((s) => {
      const theirs = new Set(this.parentIds(s.id));
      const same = theirs.size === myParents.size && [...theirs].every((x) => myParents.has(x));
      return { ...s, half: !same };
    });
    siblings.sort((a, b) => (a.birth_year ?? 9999) - (b.birth_year ?? 9999));

    const citations = this.db
      .prepare(
        `SELECT c.*, s.id AS s_id, s.title AS s_title, s.author AS s_author, s.publication AS s_publication,
           s.repository AS s_repository, s.url AS s_url, s.notes AS s_notes, s.created_at AS s_created_at
         FROM citation c JOIN source s ON s.id = c.source_id
         WHERE c.person_id = ? OR c.event_id IN (SELECT id FROM event WHERE person_id = ?)
         ORDER BY c.created_at`,
      )
      .all(id, id) as Record<string, unknown>[];

    return {
      person,
      parents,
      families,
      siblings,
      events: this.listEvents({ person_id: id }),
      media: this.listMedia({ person_id: id }),
      citations: citations.map((r) => ({
        id: r.id as string, source_id: r.source_id as string, person_id: r.person_id as string | null,
        family_id: r.family_id as string | null, event_id: r.event_id as string | null, page: r.page as string | null,
        quality: r.quality as number | null, text: r.text as string | null, created_at: r.created_at as string,
        source: {
          id: r.s_id as string, title: r.s_title as string, author: r.s_author as string | null,
          publication: r.s_publication as string | null, repository: r.s_repository as string | null,
          url: r.s_url as string | null, notes: r.s_notes as string | null, created_at: r.s_created_at as string,
        },
      })),
      tasks: this.listTasks({ person_id: id }),
    };
  }

  /** Ancestors `up` generations and descendants `down` generations of rootId, with their partners. */
  tree(rootId: string, up = 4, down = 2): TreeData {
    this.requirePerson(rootId);
    const people = new Set<string>([rootId]);
    const families = new Map<string, Family>();

    let frontier = [rootId];
    for (let g = 0; g < up && frontier.length; g++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const { family } of this.familiesAsChild(id)) {
          families.set(family.id, family);
          for (const p of [family.partner1_id, family.partner2_id]) {
            if (p && !people.has(p) && this.getPerson(p)) (people.add(p), next.push(p));
          }
        }
      }
      frontier = next;
    }

    frontier = [rootId];
    for (let g = 0; g < down && frontier.length; g++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const f of this.familiesAsPartner(id)) {
          families.set(f.id, f);
          const partner = f.partner1_id === id ? f.partner2_id : f.partner1_id;
          if (partner && this.getPerson(partner)) people.add(partner);
          for (const c of f.children) if (!people.has(c.child_id)) (people.add(c.child_id), next.push(c.child_id));
        }
      }
      frontier = next;
    }
    // Root's partners even when down = 0.
    for (const f of this.familiesAsPartner(rootId)) {
      families.set(f.id, f);
      const partner = f.partner1_id === rootId ? f.partner2_id : f.partner1_id;
      if (partner && this.getPerson(partner)) people.add(partner);
    }

    const summaries = this.summaries([...people]);
    const present = new Set(summaries.map((s) => s.id));
    return {
      root_id: rootId,
      people: summaries,
      families: [...families.values()].map((f) => ({
        id: f.id,
        partner1_id: f.partner1_id && present.has(f.partner1_id) ? f.partner1_id : null,
        partner2_id: f.partner2_id && present.has(f.partner2_id) ? f.partner2_id : null,
        children: f.children.map((c) => c.child_id).filter((c) => present.has(c)),
      })),
    };
  }

  stats(): Stats {
    const one = (sql: string, ...args: unknown[]) => (this.db.prepare(sql).get(...args) as { n: number | null }).n;
    const living = (this.db
      .prepare('SELECT is_living, death_date, death_date_sort, birth_date_sort FROM person WHERE deleted_at IS NULL')
      .all() as { is_living: number | null; death_date: string | null; death_date_sort: number | null; birth_date_sort: number | null }[])
      .filter((r) => effectiveLiving({ ...r, is_living: r.is_living === null ? null : r.is_living === 1 }) === true).length;
    const earliest = one('SELECT MIN(birth_date_sort) AS n FROM person WHERE deleted_at IS NULL AND birth_date_sort > 0');
    return {
      people: one('SELECT COUNT(*) AS n FROM person WHERE deleted_at IS NULL') ?? 0,
      families: one('SELECT COUNT(*) AS n FROM family WHERE deleted_at IS NULL') ?? 0,
      media: one('SELECT COUNT(*) AS n FROM media') ?? 0,
      sources: one('SELECT COUNT(*) AS n FROM source') ?? 0,
      living,
      earliest_year: yearOfSort(earliest),
    };
  }

  // ---------------------------------------------------------------- duplicates & merge

  /** People with the same normalised name whose birth years are within 2 (or unknown on either side). */
  findDuplicates(personId: string): PersonSummary[] {
    const p = this.personRow(personId);
    if (!p) throw new NotFoundError('person', personId);
    if (!p.name_norm) return [];
    const year = yearOfSort(p.birth_date_sort);
    const rows = this.db
      .prepare('SELECT id, birth_date_sort FROM person WHERE deleted_at IS NULL AND name_norm = ? AND id != ? ORDER BY birth_date_sort')
      .all(p.name_norm, personId) as { id: string; birth_date_sort: number | null }[];
    const ids = rows
      .filter((r) => {
        const y = yearOfSort(r.birth_date_sort);
        return year === null || y === null || Math.abs(y - year) <= 2;
      })
      .map((r) => r.id);
    return this.summaries(ids);
  }

  /**
   * Merges otherId into keepId: every link moves to keepId, keepId's empty fields are filled from
   * otherId, external ids are combined, and otherId is soft-deleted.
   */
  mergePeople(keepId: string, otherId: string): Person {
    if (keepId === otherId) throw new Error('cannot merge a person with themselves');
    return this.tx(() => {
      const keep = this.requirePerson(keepId);
      const other = this.requirePerson(otherId);
      const d = this.db;

      d.prepare('UPDATE family SET partner1_id = ? WHERE partner1_id = ?').run(keepId, otherId);
      d.prepare('UPDATE family SET partner2_id = ? WHERE partner2_id = ?').run(keepId, otherId);
      // A family where both partners are now the same person loses the duplicate slot.
      d.prepare('UPDATE family SET partner2_id = NULL WHERE partner1_id = ? AND partner2_id = ?').run(keepId, keepId);
      d.prepare('UPDATE OR IGNORE family_child SET child_id = ? WHERE child_id = ?').run(keepId, otherId);
      d.prepare('DELETE FROM family_child WHERE child_id = ?').run(otherId);
      // keep cannot be a child of a family it is a partner of
      d.prepare(
        'DELETE FROM family_child WHERE child_id = ? AND family_id IN (SELECT id FROM family WHERE partner1_id = ? OR partner2_id = ?)',
      ).run(keepId, keepId, keepId);
      d.prepare('UPDATE event SET person_id = ? WHERE person_id = ?').run(keepId, otherId);
      d.prepare(
        `UPDATE media_link SET person_id = ? WHERE person_id = ?
           AND media_id NOT IN (SELECT media_id FROM media_link WHERE person_id = ?)`,
      ).run(keepId, otherId, keepId);
      d.prepare('DELETE FROM media_link WHERE person_id = ?').run(otherId);
      d.prepare('UPDATE citation SET person_id = ? WHERE person_id = ?').run(keepId, otherId);
      d.prepare('UPDATE research_task SET person_id = ? WHERE person_id = ?').run(keepId, otherId);

      this.mergeDuplicateFamilies(keepId);

      const filled: Record<string, unknown> = {};
      for (const k of PERSON_FIELDS) {
        if (k === 'external_ids' || k === 'sex') continue;
        if (blank(keep[k]) && !blank(other[k])) filled[k] = other[k];
      }
      if (keep.sex === 'U' && other.sex !== 'U') filled.sex = other.sex;
      filled.external_ids = { ...other.external_ids, ...keep.external_ids };
      const merged = { ...keep, ...filled } as Person;
      const cols = this.personColumns(merged);
      d.prepare(`UPDATE person SET ${Object.keys(cols).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @t WHERE id = @id`).run({
        ...cols, t: now(), id: keepId,
      });
      if (merged.primary_media_id) {
        d.prepare('UPDATE media_link SET is_primary = (media_id = ?) WHERE person_id = ?').run(merged.primary_media_id, keepId);
      }
      d.prepare('UPDATE person SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), otherId);
      const after = this.getPerson(keepId)!;
      this.writeAudit('merge', 'person', keepId, { keep, other }, after);
      return after;
    });
  }

  /** After a merge, two families of the same couple are folded into one. */
  private mergeDuplicateFamilies(personId: string): void {
    const fams = this.familiesAsPartner(personId);
    const byPartner = new Map<string, Family>();
    for (const f of fams) {
      const partner = f.partner1_id === personId ? f.partner2_id : f.partner1_id;
      if (!partner) continue;
      const first = byPartner.get(partner);
      if (!first) {
        byPartner.set(partner, f);
        continue;
      }
      const d = this.db;
      d.prepare('UPDATE OR IGNORE family_child SET family_id = ? WHERE family_id = ?').run(first.id, f.id);
      d.prepare('DELETE FROM family_child WHERE family_id = ?').run(f.id);
      d.prepare('UPDATE event SET family_id = ? WHERE family_id = ?').run(first.id, f.id);
      d.prepare('UPDATE media_link SET family_id = ? WHERE family_id = ?').run(first.id, f.id);
      d.prepare('UPDATE citation SET family_id = ? WHERE family_id = ?').run(first.id, f.id);
      const fill: Record<string, unknown> = {};
      for (const k of ['marriage_date', 'marriage_place', 'divorce_date', 'notes'] as const) {
        if (blank(first[k]) && !blank(f[k])) fill[k] = f[k];
      }
      if (first.kind === 'unknown' && f.kind !== 'unknown') fill.kind = f.kind;
      if (Object.keys(fill).length) this.updateFamily(first.id, fill);
      d.prepare('UPDATE family SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), f.id);
      this.writeAudit('merge', 'family', first.id, { keep: first, other: f }, this.getFamily(first.id));
    }
  }

  // ---------------------------------------------------------------- users, sessions, tokens

  private toUser(r: { id: string; email: string; name: string | null; role: Role; created_at: string }): User {
    return { id: r.id, email: r.email, name: r.name, role: r.role, created_at: r.created_at };
  }

  createUser(input: { email: string; password: string; name?: string | null; role?: Role }): User {
    const email = input.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error('invalid email');
    if (input.password.length < 8) throw new Error('password must have at least 8 characters');
    return this.tx(() => {
      const id = newId();
      this.db
        .prepare('INSERT INTO app_user (id, email, name, password_hash, role, created_at) VALUES (?,?,?,?,?,?)')
        .run(id, email, input.name ?? null, hashPassword(input.password), input.role ?? 'viewer', now());
      const out = this.getUser(id)!;
      this.writeAudit('create', 'app_user', id, null, out);
      return out;
    });
  }

  getUser(id: string): User | null {
    const r = this.db.prepare('SELECT * FROM app_user WHERE id = ?').get(id) as Parameters<Repo['toUser']>[0] | undefined;
    return r ? this.toUser(r) : null;
  }

  getUserByEmail(email: string): User | null {
    const r = this.db.prepare('SELECT * FROM app_user WHERE email = ?').get(email.trim().toLowerCase()) as Parameters<Repo['toUser']>[0] | undefined;
    return r ? this.toUser(r) : null;
  }

  listUsers(): User[] {
    return (this.db.prepare('SELECT * FROM app_user ORDER BY created_at').all() as Parameters<Repo['toUser']>[0][]).map((r) => this.toUser(r));
  }

  /** Returns the user when the password matches, null otherwise (also for unknown emails). */
  verifyPassword(email: string, password: string): User | null {
    const r = this.db.prepare('SELECT * FROM app_user WHERE email = ?').get(email.trim().toLowerCase()) as
      | (Parameters<Repo['toUser']>[0] & { password_hash: string })
      | undefined;
    if (!r) {
      checkPassword(password, hashPassword('timing-equaliser')); // similar cost for unknown emails
      return null;
    }
    return checkPassword(password, r.password_hash) ? this.toUser(r) : null;
  }

  setPassword(userId: string, password: string): void {
    if (password.length < 8) throw new Error('password must have at least 8 characters');
    this.tx(() => {
      const u = this.getUser(userId);
      if (!u) throw new NotFoundError('app_user', userId);
      this.db.prepare('UPDATE app_user SET password_hash = ? WHERE id = ?').run(hashPassword(password), userId);
      this.db.prepare('DELETE FROM session WHERE user_id = ?').run(userId);
      this.writeAudit('update', 'app_user', userId, u, { ...u, password: 'changed' });
    });
  }

  updateUser(userId: string, patch: { name?: string | null; role?: Role }): User {
    return this.tx(() => {
      const before = this.getUser(userId);
      if (!before) throw new NotFoundError('app_user', userId);
      const n = { ...before, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as User;
      this.db.prepare('UPDATE app_user SET name = ?, role = ? WHERE id = ?').run(n.name, n.role, userId);
      const after = this.getUser(userId)!;
      this.writeAudit('update', 'app_user', userId, before, after);
      return after;
    });
  }

  deleteUser(userId: string): void {
    this.tx(() => {
      const before = this.getUser(userId);
      if (!before) throw new NotFoundError('app_user', userId);
      this.db.prepare('DELETE FROM app_user WHERE id = ?').run(userId);
      this.writeAudit('delete', 'app_user', userId, before, null);
    });
  }

  /** Sessions are not audited: they are credentials, not tree data. */
  createSession(userId: string, days = SESSION_DAYS): Session {
    if (!this.getUser(userId)) throw new NotFoundError('app_user', userId);
    const s: Session = {
      id: randomBytes(32).toString('hex'),
      user_id: userId,
      expires_at: new Date(Date.now() + days * 86400_000).toISOString(),
    };
    this.db.prepare('INSERT INTO session (id, user_id, expires_at) VALUES (?,?,?)').run(s.id, s.user_id, s.expires_at);
    return s;
  }

  /** Returns the live session and its user; expired sessions are deleted and yield null. */
  getSession(id: string): { session: Session; user: User } | null {
    const s = this.db.prepare('SELECT * FROM session WHERE id = ?').get(id) as Session | undefined;
    if (!s) return null;
    if (s.expires_at <= new Date().toISOString()) {
      this.db.prepare('DELETE FROM session WHERE id = ?').run(id);
      return null;
    }
    const user = this.getUser(s.user_id);
    return user ? { session: s, user } : null;
  }

  deleteSession(id: string): void {
    this.db.prepare('DELETE FROM session WHERE id = ?').run(id);
  }

  purgeExpiredSessions(): number {
    return this.db.prepare('DELETE FROM session WHERE expires_at <= ?').run(new Date().toISOString()).changes;
  }

  /** Creates an API token. The plaintext is returned once; only its sha256 is stored. */
  createToken(userId: string, name: string): { token: string; record: ApiToken } {
    if (!this.getUser(userId)) throw new NotFoundError('app_user', userId);
    return this.tx(() => {
      const id = newId();
      const token = `rz_${randomBytes(32).toString('hex')}`;
      this.db
        .prepare('INSERT INTO api_token (id, user_id, name, token_hash, created_at) VALUES (?,?,?,?,?)')
        .run(id, userId, name, sha256Hex(token), now());
      const record = this.getToken(id)!;
      this.writeAudit('create', 'api_token', id, null, record);
      return { token, record };
    });
  }

  getToken(id: string): ApiToken | null {
    return (
      (this.db.prepare('SELECT id, user_id, name, created_at, last_used_at FROM api_token WHERE id = ?').get(id) as ApiToken | undefined) ?? null
    );
  }

  listTokens(userId?: string): ApiToken[] {
    const sql = 'SELECT id, user_id, name, created_at, last_used_at FROM api_token';
    return (userId ? this.db.prepare(`${sql} WHERE user_id = ? ORDER BY created_at`).all(userId) : this.db.prepare(`${sql} ORDER BY created_at`).all()) as ApiToken[];
  }

  /** Checks a plaintext token; on success updates last_used_at and returns the token and its user. */
  verifyToken(token: string): { token: ApiToken; user: User } | null {
    const r = this.db.prepare('SELECT id, user_id FROM api_token WHERE token_hash = ?').get(sha256Hex(token)) as
      | { id: string; user_id: string }
      | undefined;
    if (!r) return null;
    const user = this.getUser(r.user_id);
    if (!user) return null;
    this.db.prepare('UPDATE api_token SET last_used_at = ? WHERE id = ?').run(now(), r.id);
    return { token: this.getToken(r.id)!, user };
  }

  deleteToken(id: string): void {
    this.tx(() => {
      const before = this.getToken(id);
      if (!before) throw new NotFoundError('api_token', id);
      this.db.prepare('DELETE FROM api_token WHERE id = ?').run(id);
      this.writeAudit('delete', 'api_token', id, before, null);
    });
  }

  // ---------------------------------------------------------------- misc

  /** Soft-deletes every person and family (GEDCOM "replace" import). One audit row. */
  softDeleteTree(): { people: number; families: number } {
    return this.tx(() => {
      const t = now();
      const people = this.db.prepare('UPDATE person SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL').run(t, t).changes;
      const families = this.db.prepare('UPDATE family SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL').run(t, t).changes;
      this.writeAudit('delete', 'tree', null, { people, families }, null);
      return { people, families };
    });
  }

  /** Appends markdown to a person's bio (used by the MCP add_note_to_bio tool). */
  appendBio(personId: string, markdown: string): Person {
    const p = this.requirePerson(personId);
    const bio = p.bio && p.bio.trim() ? `${p.bio.trimEnd()}\n\n${markdown.trim()}` : markdown.trim();
    return this.updatePerson(personId, { bio });
  }

  /** Summary helper used by callers that already hold a Person. */
  summarize(p: Person): PersonSummary {
    const m = p.primary_media_id ? this.getMedia(p.primary_media_id) : null;
    return toSummary(p, m?.file_name ?? null);
  }
}
