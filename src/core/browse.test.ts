// Settings, people filters, surname index and detailed statistics. Invented people only.
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from './db.js';
import { NotFoundError, Repo } from './repo.js';

let repo: Repo;
beforeEach(() => {
  repo = new Repo(openDb(':memory:'), 'user:test');
});

/** Five invented people over four generations' worth of dates; A+B -> C -> D, plus a living E. */
function smallTree() {
  const a = repo.createPerson({
    given_names: 'Avelino', surname: 'Barroca', sex: 'M', birth_date: '1850', death_date: '1920',
    birth_place: 'Aldeia Nova', death_place: 'Aldeia Nova',
  });
  const b = repo.createPerson({
    given_names: 'Gertrudes', surname: 'Barroca', birth_surname: 'Lameira', sex: 'F', birth_date: '3 FEB 1855',
    death_date: '1935', birth_place: 'Vila Inventada', death_place: 'Aldeia Nova',
  });
  const c = repo.createPerson({
    given_names: 'Firmino', surname: 'Barroca', sex: 'M', birth_date: '1880', death_date: '1950',
    birth_place: 'Aldeia Nova', death_place: 'Vila Inventada',
  });
  const d = repo.createPerson({ given_names: 'Olímpia', surname: 'Barroca', sex: 'F', birth_date: '1910', death_date: '1990', birth_place: 'Vila Inventada' });
  const e = repo.createPerson({ given_names: 'Tomás', surname: 'Ervedosa', sex: 'M', birth_date: '1992', birth_place: 'Aldeia Nova' });
  repo.addRelationship(c.id, a.id, 'parent');
  repo.addRelationship(c.id, b.id, 'parent');
  repo.addRelationship(d.id, c.id, 'parent');
  return { a, b, c, d, e };
}

describe('settings', () => {
  it('starts empty, updates a subset, validates the person and is audited', () => {
    expect(repo.getSettings()).toEqual({ home_person_id: null, tree_name: null });
    const p = repo.createPerson({ given_names: 'Leontina', surname: 'Carvalhal' });
    expect(repo.updateSettings({ home_person_id: p.id })).toEqual({ home_person_id: p.id, tree_name: null });
    expect(repo.updateSettings({ tree_name: '  Família Carvalhal ' })).toEqual({ home_person_id: p.id, tree_name: 'Família Carvalhal' });
    expect(() => repo.updateSettings({ home_person_id: 'nobody' })).toThrow(NotFoundError);
    const log = repo.auditQuery({ entity: 'setting' });
    expect(log).toHaveLength(2);
    expect(log[0]!.before).toEqual({ home_person_id: p.id, tree_name: null });
    expect(log[0]!.after).toEqual({ home_person_id: p.id, tree_name: 'Família Carvalhal' });
    // no-op writes leave no audit row
    repo.updateSettings({ tree_name: 'Família Carvalhal' });
    expect(repo.auditQuery({ entity: 'setting' })).toHaveLength(2);
  });

  it('forgets a home person who was deleted', () => {
    const p = repo.createPerson({ given_names: 'Leontina' });
    repo.updateSettings({ home_person_id: p.id });
    repo.deletePerson(p.id);
    expect(repo.getSettings().home_person_id).toBeNull();
  });
});

describe('listPeople filters', () => {
  const names = (r: { items: { display_name: string }[] }) => r.items.map((p) => p.display_name);

  it('surname matches surname or birth surname as whole words, ignoring accents', () => {
    repo.createPerson({ given_names: 'Amélia', surname: 'Conceição' });
    repo.createPerson({ given_names: 'Bento', surname: 'Pereira da Conceicao' });
    repo.createPerson({ given_names: 'Clara', surname: 'Moura', birth_surname: 'CONCEIÇÃO' });
    repo.createPerson({ given_names: 'Duarte', surname: 'Conceiçãozinho' });
    const r = repo.listPeople({ surname: 'conceicao' });
    expect(r.total).toBe(3);
    expect(names(r).sort()).toEqual(['Amélia Conceição', 'Bento Pereira da Conceicao', 'Clara Moura']);
    expect(names(repo.listPeople({ surname: 'da Conceição' }))).toEqual(['Bento Pereira da Conceicao']);
  });

  it('place is an accent-insensitive substring of birth or death place', () => {
    const { a, b, c, d } = smallTree();
    const ids = repo.listPeople({ place: 'vila inventada' }).items.map((p) => p.id).sort();
    expect(ids).toEqual([b.id, c.id, d.id].sort());
    expect(repo.listPeople({ place: 'NOVA' }).items.map((p) => p.id)).toContain(a.id);
  });

  it('filters by birth years and living status, and sorts', async () => {
    const { a, b, c, d, e } = smallTree();
    repo.createPerson({ given_names: 'Sem', surname: 'Data' });
    expect(repo.listPeople({ born_from: 1855, born_to: 1910, sort: 'birth' }).items.map((p) => p.id)).toEqual([b.id, c.id, d.id]);
    expect(repo.listPeople({ born_to: 1850 }).items.map((p) => p.id)).toEqual([a.id]);
    expect(repo.listPeople({ living: true }).items.map((p) => p.id)).toEqual([e.id]);
    const dead = repo.listPeople({ living: false });
    expect(dead.total).toBe(4); // the undated person is unknown, in neither list
    const explicit = repo.createPerson({ given_names: 'Zulmira', birth_date: '1800', is_living: true });
    expect(repo.listPeople({ living: true }).items.map((p) => p.id).sort()).toEqual([e.id, explicit.id].sort());
    expect(repo.listPeople({ sort: '-birth', limit: 2 }).items.map((p) => p.id)).toEqual([e.id, d.id]);
    expect(repo.listPeople({ sort: 'birth', limit: 1, offset: 1 }).items.map((p) => p.id)).toEqual([a.id]);
    await new Promise((r) => setTimeout(r, 2)); // updated_at has millisecond resolution
    repo.updatePerson(c.id, { occupation: 'lavrador' });
    expect(repo.listPeople({ sort: 'updated', limit: 1 }).items[0]!.id).toBe(c.id);
  });

  it('combines a text query with filters', () => {
    smallTree();
    repo.createPerson({ given_names: 'Firmino', surname: 'Ervedosa', birth_date: '1930' });
    expect(repo.listPeople({ q: 'firmino' }).total).toBe(2);
    const r = repo.listPeople({ q: 'firmino', surname: 'barroca' });
    expect(r.total).toBe(1);
    expect(r.items[0]!.display_name).toBe('Firmino Barroca');
    expect(repo.listPeople({ q: 'firmino', sort: '-birth' }).items.map((p) => p.birth_year)).toEqual([1930, 1880]);
  });
});

describe('surnames', () => {
  it('groups spellings accent-insensitively, shows the most common, counts birth surnames', () => {
    repo.createPerson({ given_names: 'A', surname: 'Conceição' });
    repo.createPerson({ given_names: 'B', surname: 'Conceicao' });
    repo.createPerson({ given_names: 'C', surname: 'Moura', birth_surname: 'Conceição' });
    repo.createPerson({ given_names: 'D', surname: 'Silva', birth_surname: 'silva' }); // one person, counted once
    repo.createPerson({ given_names: 'E', surname: 'Abreu' });
    const gone = repo.createPerson({ given_names: 'F', surname: 'Abreu' });
    repo.deletePerson(gone.id);
    expect(repo.surnames()).toEqual([
      { surname: 'Conceição', count: 3 },
      { surname: 'Abreu', count: 1 },
      { surname: 'Moura', count: 1 },
      { surname: 'Silva', count: 1 },
    ]);
  });
});

describe('statsDetails', () => {
  it('computes decades, tops, lifespans, generations and task counts on a small tree', () => {
    const { a, b, c, d, e } = smallTree();
    repo.createTask({ title: 'Conflito: data de nascimento', person_id: c.id });
    repo.createTask({ title: 'Procurar assento de baptismo', status: 'doing' });
    repo.createTask({ title: 'Conflito: resolvido', status: 'done' });
    const s = repo.statsDetails();
    expect(s.by_decade).toEqual([
      { decade: 1850, births: 2, deaths: 0 },
      { decade: 1880, births: 1, deaths: 0 },
      { decade: 1910, births: 1, deaths: 0 },
      { decade: 1920, births: 0, deaths: 1 },
      { decade: 1930, births: 0, deaths: 1 },
      { decade: 1950, births: 0, deaths: 1 },
      { decade: 1990, births: 1, deaths: 1 },
    ]);
    expect(s.top_surnames).toEqual([
      { surname: 'Barroca', count: 4 },
      { surname: 'Ervedosa', count: 1 },
      { surname: 'Lameira', count: 1 },
    ]);
    expect(s.top_places).toEqual([
      { place: 'Aldeia Nova', count: 5 },
      { place: 'Vila Inventada', count: 3 },
    ]);
    expect(s.avg_lifespan).toBe(75);
    expect(s.oldest_ancestors.map((p) => p.id)).toEqual([a.id, b.id, c.id, d.id, e.id]);
    expect(s.longest_lived.map((p) => [p.id, p.age])).toEqual([[b.id, 80], [d.id, 80], [a.id, 70], [c.id, 70]]);
    expect(s.longest_lived[0]!.display_name).toBe('Gertrudes Barroca');
    expect(s.max_generations).toBe(3);
    expect(s.tasks_open).toBe(2);
    expect(s.conflicts_open).toBe(1);
  });

  it('is empty-safe', () => {
    expect(repo.statsDetails()).toEqual({
      by_decade: [], top_surnames: [], top_places: [], avg_lifespan: null, oldest_ancestors: [], longest_lived: [],
      max_generations: 0, tasks_open: 0, conflicts_open: 0,
    });
    repo.createPerson({ given_names: 'Só' });
    expect(repo.statsDetails().max_generations).toBe(1);
  });
});

describe('tasks', () => {
  it('lists newest first with person summaries, filters by q and status, deletes with audit', async () => {
    const p = repo.createPerson({ given_names: 'Ermelinda', surname: 'Souto' });
    const t1 = repo.createTask({ title: 'Procurar baptismo', person_id: p.id, notes: 'Arquivo de Vila Inventada' });
    await new Promise((r) => setTimeout(r, 2));
    const t2 = repo.createTask({ title: 'Ver recenseamento', status: 'doing' });
    const all = repo.listTasksWithPeople();
    expect(all.map((t) => t.id)).toEqual([t2.id, t1.id]);
    expect(all[1]!.person).toMatchObject({ id: p.id, display_name: 'Ermelinda Souto' });
    expect(all[0]!.person).toBeNull();
    expect(repo.listTasksWithPeople({ q: 'INVENTADA' }).map((t) => t.id)).toEqual([t1.id]);
    expect(repo.listTasksWithPeople({ q: 'baptismo', status: 'doing' })).toEqual([]);
    expect(repo.listTasksWithPeople({ person_id: p.id }).map((t) => t.id)).toEqual([t1.id]);
    repo.deleteTask(t1.id);
    expect(repo.getTask(t1.id)).toBeNull();
    expect(repo.audit(1)[0]).toMatchObject({ action: 'delete', entity: 'research_task', entity_id: t1.id });
    expect(() => repo.deleteTask(t1.id)).toThrow(NotFoundError);
  });
});

describe('auditQuery', () => {
  it('filters by entity and entity id with offset', () => {
    const p = repo.createPerson({ given_names: 'Ana' });
    repo.updatePerson(p.id, { surname: 'Pinhal' });
    repo.createTask({ title: 'x' });
    expect(repo.auditQuery({ entity: 'person' }).map((e) => e.action)).toEqual(['update', 'create']);
    expect(repo.auditQuery({ entity_id: p.id, offset: 1 }).map((e) => e.action)).toEqual(['create']);
    expect(repo.auditQuery({ limit: 1 })[0]!.entity).toBe('research_task');
  });
});
