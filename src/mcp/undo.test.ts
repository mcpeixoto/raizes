// MCP tools added in v0.2, undo_change first. Invented people only.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Kit, makeKit } from '../server/app.testkit.js';

let kit: Kit;
beforeEach(() => {
  kit = makeKit({ publicUrl: 'https://raizes.example.test' });
});
afterEach(() => kit.cleanup());

let rpcId = 0;
async function call(name: string, args: unknown, token: string) {
  const res = await kit.req('/mcp', {
    method: 'POST',
    token,
    headers: { accept: 'application/json, text/event-stream' },
    json: { jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } },
  });
  expect(res.status).toBe(200);
  const result = ((await res.json()) as any).result;
  const text = result.content[0].text as string;
  return { isError: !!result.isError, text, data: result.isError ? null : JSON.parse(text) };
}

describe('MCP undo_change', () => {
  it('reverts a change listed by recent_changes, audited as the token, and refuses viewers and repeats', async () => {
    const editor = kit.token('editor');
    const viewer = kit.token('viewer');
    const created = await call('create_person', { given_names: 'Aurélio', surname: 'Penedo' }, editor.token);
    const changes = await call('recent_changes', { limit: 1 }, editor.token);
    const entry = changes.data[0];
    expect(entry).toMatchObject({ action: 'create', entity: 'person', entity_id: created.data.id });

    const denied = await call('undo_change', { audit_id: entry.id }, viewer.token);
    expect(denied.isError).toBe(true);
    expect(denied.text).toMatch(/viewer/);

    const undone = await call('undo_change', { audit_id: entry.id }, editor.token);
    expect(undone.data).toEqual({ ok: true, entity: 'person', entity_id: created.data.id });
    expect(kit.repo.getPerson(created.data.id)).toBeNull();
    expect(kit.repo.audit(1)[0]).toMatchObject({ action: 'delete', actor: `token:${editor.id}` });

    const again = await call('undo_change', { audit_id: entry.id }, editor.token);
    expect(again.isError).toBe(true);
    expect(again.text).toMatch(/changed after/);
  });
});

describe('MCP settings, surnames and statistics', () => {
  it('sets the home person, lists surnames, gives statistics and filters search_people', async () => {
    const editor = kit.token('editor');
    const p = kit.repo.createPerson({ given_names: 'Aurélio', surname: 'Penedo', birth_date: '1901', death_date: '1971' });
    kit.repo.createPerson({ given_names: 'Aurora', surname: 'Pênedo', birth_date: '1999' });
    expect((await call('set_home_person', { person_id: p.id }, editor.token)).data).toEqual({ home_person_id: p.id, tree_name: null });
    const s = await call('get_settings', {}, editor.token);
    expect(s.data.home_person).toMatchObject({ id: p.id, display_name: 'Aurélio Penedo' });
    expect((await call('list_surnames', {}, editor.token)).data).toEqual([{ surname: 'Penedo', count: 2 }]);
    const st = await call('tree_statistics', {}, editor.token);
    expect(st.data.avg_lifespan).toBe(70);
    const found = await call('search_people', { surname: 'penedo', living: true }, editor.token);
    expect(found.data.map((x: any) => x.display_name)).toEqual(['Aurora Pênedo']);
    const q = await call('search_people', { query: 'aur', born_to: 1950 }, editor.token);
    expect(q.data.map((x: any) => x.id)).toEqual([p.id]);
  });
});
