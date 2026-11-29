// HTTP routes added in v0.2: public config, settings, people filters, surnames, stats details,
// tasks with people, audit filters and undo. Invented people only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Kit, makeKit } from './app.testkit.js';

let kit: Kit;
beforeEach(() => {
  kit = makeKit();
});
afterEach(() => kit.cleanup());

async function json<T = any>(res: Response | Promise<Response>): Promise<T> {
  return (await res).json() as Promise<T>;
}

describe('GET /api/public/config', () => {
  it('needs no auth, has exactly the public fields and never tree data', async () => {
    kit.repo.createPerson({ given_names: 'Segredina', surname: 'Escondida', birth_place: 'Lugar Oculto' });
    kit.repo.updateSettings({ tree_name: 'Família Escondida' });
    for (const init of [{}, { token: 'garbage' }, { cookie: 'raizes_session=nope' }]) {
      const res = await kit.req('/api/public/config', init);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ landing_enabled: false, version: 'test', repo_url: 'https://github.com/mcpeixoto/raizes' });
      expect(text).not.toMatch(/Segredina|Escondida|Oculto/);
    }
  });

  it('reports the landing flag from the app options', async () => {
    const k = makeKit({ landingEnabled: true });
    expect((await json(k.req('/api/public/config'))).landing_enabled).toBe(true);
    k.cleanup();
  });

  it('every other new route still needs auth', async () => {
    for (const [method, path] of [
      ['GET', '/api/settings'], ['PATCH', '/api/settings'], ['GET', '/api/surnames'], ['GET', '/api/stats/details'],
      ['GET', '/api/tasks'], ['DELETE', '/api/tasks/x'], ['POST', '/api/audit/1/undo'], ['GET', '/api/people?surname=x'],
      ['GET', '/api/public/other'],
    ] as const) {
      expect((await kit.req(path, { method, json: method === 'GET' ? undefined : {} })).status, `${method} ${path}`).toBe(401);
    }
  });
});

describe('settings', () => {
  it('viewers read, editors write, unknown people are 404, and changes are audited', async () => {
    const viewer = await kit.login('viewer');
    const editor = await kit.login('editor');
    const p = kit.repo.createPerson({ given_names: 'Ilda', surname: 'Ramalhal' });
    expect(await json(kit.req('/api/settings', { cookie: viewer }))).toEqual({ home_person_id: null, tree_name: null });
    expect((await kit.req('/api/settings', { method: 'PATCH', cookie: viewer, json: { tree_name: 'x' } })).status).toBe(403);
    const res = await kit.req('/api/settings', { method: 'PATCH', cookie: editor, json: { home_person_id: p.id } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ home_person_id: p.id, tree_name: null });
    expect(await json(kit.req('/api/settings', { method: 'PATCH', cookie: editor, json: { tree_name: 'Os Ramalhal' } })))
      .toEqual({ home_person_id: p.id, tree_name: 'Os Ramalhal' });
    expect((await kit.req('/api/settings', { method: 'PATCH', cookie: editor, json: { home_person_id: 'nobody' } })).status).toBe(404);
    expect((await kit.req('/api/settings', { method: 'PATCH', cookie: editor, json: { other: 1 } })).status).toBe(400);
    const audit = await json(kit.req('/api/audit?entity=setting', { cookie: viewer }));
    expect(audit.items).toHaveLength(2);
    expect(audit.items[0].actor).toBe(`user:${kit.users.editor.id}`);
  });
});

describe('people, surnames and stats', () => {
  it('filters people and validates query parameters', async () => {
    const cookie = await kit.login('viewer');
    kit.repo.createPerson({ given_names: 'Amélia', surname: 'Conceição', birth_date: '1890', birth_place: 'Vila Inventada' });
    kit.repo.createPerson({ given_names: 'Bento', surname: 'Moura', birth_surname: 'Conceicao', birth_date: '1950' });
    kit.repo.createPerson({ given_names: 'Clara', surname: 'Moura', birth_date: '2001' });
    const get = (qs: string) => json(kit.req(`/api/people?${qs}`, { cookie }));
    const conc = await get('surname=CONCEICAO&sort=-birth');
    expect(conc.total).toBe(2);
    expect(conc.items.map((p: any) => p.display_name)).toEqual(['Bento Moura', 'Amélia Conceição']);
    expect((await get('place=inventada')).items.map((p: any) => p.display_name)).toEqual(['Amélia Conceição']);
    expect((await get('born_from=1900&born_to=1999')).items.map((p: any) => p.display_name)).toEqual(['Bento Moura']);
    expect((await get('living=true')).items.map((p: any) => p.display_name).sort()).toEqual(['Bento Moura', 'Clara Moura']);
    expect((await get('living=false')).total).toBe(1);
    expect((await get('q=moura&sort=birth&limit=1&offset=1')).items.map((p: any) => p.display_name)).toEqual(['Clara Moura']);
    for (const bad of ['living=maybe', 'sort=age', 'born_from=19x0']) {
      expect((await kit.req(`/api/people?${bad}`, { cookie })).status, bad).toBe(400);
    }
  });

  it('lists surnames and detailed statistics', async () => {
    const cookie = await kit.login('viewer');
    const a = kit.repo.createPerson({ given_names: 'Avelino', surname: 'Barroca', birth_date: '1850', death_date: '1920', birth_place: 'Aldeia Nova' });
    const c = kit.repo.createPerson({ given_names: 'Firmino', surname: 'Barroca', birth_date: '1880', death_date: '1950' });
    kit.repo.createPerson({ given_names: 'Rosa', surname: 'Bárroca' });
    kit.repo.addRelationship(c.id, a.id, 'parent');
    kit.repo.createTask({ title: 'Conflito: data' });
    expect(await json(kit.req('/api/surnames', { cookie }))).toEqual({ items: [{ surname: 'Barroca', count: 3 }] });
    const s = await json(kit.req('/api/stats/details', { cookie }));
    expect(Object.keys(s).sort()).toEqual([
      'avg_lifespan', 'by_decade', 'conflicts_open', 'longest_lived', 'max_generations', 'oldest_ancestors', 'tasks_open',
      'top_places', 'top_surnames',
    ]);
    expect(s.avg_lifespan).toBe(70);
    expect(s.max_generations).toBe(2);
    expect(s.longest_lived.map((p: any) => [p.display_name, p.age])).toEqual([['Avelino Barroca', 70], ['Firmino Barroca', 70]]);
    expect(s.oldest_ancestors[0].id).toBe(a.id);
    expect(s.top_places).toEqual([{ place: 'Aldeia Nova', count: 1 }]);
    expect([s.tasks_open, s.conflicts_open]).toEqual([1, 1]);
  });
});

describe('tasks', () => {
  it('lists tasks with their person, filters, and deletes (editor only)', async () => {
    const viewer = await kit.login('viewer');
    const editor = await kit.login('editor');
    const p = kit.repo.createPerson({ given_names: 'Ermelinda', surname: 'Souto' });
    const t = kit.repo.createTask({ title: 'Procurar baptismo', person_id: p.id });
    kit.repo.createTask({ title: 'Ver recenseamento', status: 'done' });
    const all = await json(kit.req('/api/tasks', { cookie: viewer }));
    expect(all.items).toHaveLength(2);
    const mine = await json(kit.req(`/api/tasks?person_id=${p.id}`, { cookie: viewer }));
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({ id: t.id, title: 'Procurar baptismo', person: { id: p.id, display_name: 'Ermelinda Souto' } });
    expect((await json(kit.req('/api/tasks?q=recenseamento&status=done', { cookie: viewer }))).items[0].person).toBeNull();
    expect((await kit.req('/api/tasks?status=later', { cookie: viewer })).status).toBe(400);
    expect((await kit.req(`/api/tasks/${t.id}`, { method: 'DELETE', cookie: viewer })).status).toBe(403);
    expect(await json(kit.req(`/api/tasks/${t.id}`, { method: 'DELETE', cookie: editor }))).toEqual({ ok: true });
    expect((await kit.req(`/api/tasks/${t.id}`, { method: 'DELETE', cookie: editor })).status).toBe(404);
  });
});

describe('audit and undo', () => {
  it('filters the audit log by entity, entity id and offset', async () => {
    const cookie = await kit.login('viewer');
    const p = kit.repo.createPerson({ given_names: 'Ana' });
    kit.repo.updatePerson(p.id, { surname: 'Pinhal' });
    kit.repo.createTask({ title: 'x' });
    const items = (qs: string) => json(kit.req(`/api/audit?${qs}`, { cookie })).then((r) => r.items.map((e: any) => e.action));
    expect(await items(`entity=person&entity_id=${p.id}`)).toEqual(['update', 'create']);
    expect(await items(`entity_id=${p.id}&offset=1`)).toEqual(['create']);
    expect(await items('entity=research_task')).toEqual(['create']);
  });

  it('undoes one change, then 409 for it, 403 for viewers, 400 for merges and bad ids, 404 for unknown', async () => {
    const viewer = await kit.login('viewer');
    const editor = await kit.login('editor');
    const p = kit.repo.createPerson({ given_names: 'Belmira', surname: 'Tojal' });
    kit.repo.updatePerson(p.id, { surname: 'Sobral' });
    const entry = kit.repo.audit(1)[0]!.id;
    const undo = (id: number | string, cookie: string) => kit.req(`/api/audit/${id}/undo`, { method: 'POST', cookie });
    expect((await undo(entry, viewer)).status).toBe(403);
    const res = await undo(entry, editor);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, entity: 'person', entity_id: p.id });
    expect(kit.repo.getPerson(p.id)!.surname).toBe('Tojal');
    expect(kit.repo.audit(1)[0]!.actor).toBe(`user:${kit.users.editor.id}`);
    const again = await undo(entry, editor);
    expect(again.status).toBe(409);
    expect((await again.json()).error).toMatch(/changed after/);

    const twin = kit.repo.createPerson({ given_names: 'Belmira', surname: 'Tojal' });
    kit.repo.mergePeople(p.id, twin.id);
    const merge = kit.repo.audit(5).find((e) => e.action === 'merge')!;
    expect((await undo(merge.id, editor)).status).toBe(400);
    expect((await undo('abc', editor)).status).toBe(400);
    expect((await undo(999_999, editor)).status).toBe(404);
  });
});
