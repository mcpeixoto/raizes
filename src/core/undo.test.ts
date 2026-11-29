// Undo of single audit entries. Invented people only.
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from './db.js';
import { ConflictError, NotFoundError, Repo } from './repo.js';

let repo: Repo;
beforeEach(() => {
  repo = new Repo(openDb(':memory:'), 'user:test');
});

const lastId = () => repo.audit(1)[0]!.id;

describe('undoAudit', () => {
  it('undoes a create (soft delete), and the same entry cannot be undone twice', () => {
    const p = repo.createPerson({ given_names: 'Belmira', surname: 'Tojal' });
    const entry = lastId();
    expect(repo.undoAudit(entry)).toEqual({ ok: true, entity: 'person', entity_id: p.id });
    expect(repo.getPerson(p.id)).toBeNull();
    expect(repo.getPerson(p.id, { includeDeleted: true })).not.toBeNull();
    expect(repo.audit(1)[0]).toMatchObject({ action: 'delete', entity: 'person', entity_id: p.id, actor: 'user:test' });
    expect(() => repo.undoAudit(entry)).toThrow(ConflictError);
  });

  it('undoes an update by writing the before fields back', () => {
    const p = repo.createPerson({ given_names: 'Belmira', surname: 'Tojal', birth_date: '1901' });
    repo.updatePerson(p.id, { surname: 'Tojal Sobral', birth_date: '1902', occupation: 'costureira' });
    repo.undoAudit(lastId());
    const back = repo.getPerson(p.id)!;
    expect(back.surname).toBe('Tojal');
    expect(back.birth_date).toBe('1901');
    expect(back.birth_date_sort).toBe(19010000);
    expect(back.occupation).toBeNull();
    // undoing the undo re-applies the change
    repo.undoAudit(lastId());
    expect(repo.getPerson(p.id)!.surname).toBe('Tojal Sobral');
  });

  it('undoes a soft delete of a person and of a family', () => {
    const a = repo.createPerson({ given_names: 'Belmira' });
    const b = repo.createPerson({ given_names: 'Custódio' });
    const f = repo.addRelationship(a.id, b.id, 'partner');
    repo.deleteFamily(f.id);
    repo.undoAudit(lastId());
    expect(repo.getFamily(f.id)).not.toBeNull();
    repo.deletePerson(a.id);
    repo.undoAudit(lastId());
    expect(repo.getPerson(a.id)?.given_names).toBe('Belmira');
    expect(repo.audit(1)[0]).toMatchObject({ action: 'create', entity: 'person', entity_id: a.id });
  });

  it('restores hard-deleted events and tasks, and removes created ones', () => {
    const p = repo.createPerson({ given_names: 'Belmira' });
    const ev = repo.createEvent({ person_id: p.id, type: 'BAPM', date: '5 MAY 1901', place: 'Aldeia Nova' });
    repo.deleteEvent(ev.id);
    repo.undoAudit(lastId());
    expect(repo.getEvent(ev.id)).toEqual(ev);
    const t = repo.createTask({ title: 'Procurar óbito', person_id: p.id });
    repo.deleteTask(t.id);
    repo.undoAudit(lastId());
    expect(repo.getTask(t.id)).toEqual(t);
    const ev2 = repo.createEvent({ person_id: p.id, type: 'RESI' });
    repo.undoAudit(lastId());
    expect(repo.getEvent(ev2.id)).toBeNull();
  });

  it('undoes a source creation only while it is not cited', () => {
    const s = repo.createSource({ title: 'Registos inventados' });
    const created = lastId();
    const p = repo.createPerson({ given_names: 'Belmira' });
    const cit = repo.createCitation({ source_id: s.id, person_id: p.id });
    expect(() => repo.undoAudit(created)).toThrow(/still cited/);
    repo.deleteCitation(cit.id);
    repo.undoAudit(created);
    expect(repo.getSource(s.id)).toBeNull();
  });

  it('undoes a child added to a family', () => {
    const a = repo.createPerson({ given_names: 'Pai' });
    const c1 = repo.createPerson({ given_names: 'Filho' });
    const c2 = repo.createPerson({ given_names: 'Filha' });
    const f = repo.createFamily({ partner1_id: a.id, children: [{ child_id: c1.id }] });
    repo.addChild(f.id, c2.id);
    repo.undoAudit(lastId());
    expect(repo.getFamily(f.id)!.children.map((c) => c.child_id)).toEqual([c1.id]);
  });

  it('undoes a settings change', () => {
    repo.updateSettings({ tree_name: 'Antes' });
    repo.updateSettings({ tree_name: 'Depois' });
    repo.undoAudit(lastId());
    expect(repo.getSettings().tree_name).toBe('Antes');
  });

  it('refuses with 409 semantics when a newer change to the same entity exists', () => {
    const p = repo.createPerson({ given_names: 'Belmira' });
    const created = lastId();
    repo.updatePerson(p.id, { surname: 'Tojal' });
    expect(() => repo.undoAudit(created)).toThrow(ConflictError);
    expect(repo.getPerson(p.id)).not.toBeNull();
    // a change to someone else does not block it
    const q = repo.createPerson({ given_names: 'Outra' });
    const qCreated = lastId();
    repo.createPerson({ given_names: 'Terceira' });
    expect(repo.undoAudit(qCreated).entity_id).toBe(q.id);
  });

  it('refuses merges, imports, unknown entries and non-undoable entities', () => {
    const a = repo.createPerson({ given_names: 'Belmira', surname: 'Tojal', birth_date: '1901' });
    const b = repo.createPerson({ given_names: 'Belmira', surname: 'Tojal', birth_date: '1901' });
    repo.mergePeople(a.id, b.id);
    const merge = repo.auditQuery({ entity: 'person', entity_id: a.id })[0]!;
    expect(merge.action).toBe('merge');
    expect(() => repo.undoAudit(merge.id)).toThrow(/cannot be undone/);
    try {
      repo.undoAudit(merge.id);
    } catch (e) {
      expect(e).not.toBeInstanceOf(ConflictError);
      expect((e as Error).constructor).toBe(Error);
    }
    repo.logAudit('import', 'gedcom', 'arvore.ged', null, { created: 1 });
    expect(() => repo.undoAudit(lastId())).toThrow(/cannot be undone/);
    repo.softDeleteTree();
    expect(() => repo.undoAudit(lastId())).toThrow(/cannot be undone/);
    expect(() => repo.undoAudit(999_999)).toThrow(NotFoundError);
  });
});
