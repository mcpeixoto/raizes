import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Kit, PNG, makeKit } from '../server/app.testkit.js';
import { connectRemote, createProxyServer } from './proxy.js';
import { TOOL_NAMES } from './tools.js';

let kit: Kit;
beforeEach(() => {
  kit = makeKit({ publicUrl: 'https://raizes.example.test' });
});
afterEach(() => kit.cleanup());

let rpcId = 0;
async function rpc(path: string, method: string, params: unknown, token?: string) {
  const res = await kit.req(path, {
    method: 'POST',
    token,
    headers: { accept: 'application/json, text/event-stream' },
    json: { jsonrpc: '2.0', id: ++rpcId, method, params },
  });
  return { status: res.status, body: (await res.json()) as any };
}

const call = async (name: string, args: unknown, token: string, path = '/mcp') => {
  const r = await rpc(path, 'tools/call', { name, arguments: args }, token);
  expect(r.status).toBe(200);
  const result = r.body.result;
  return { isError: !!result.isError, text: result.content[0].text as string, data: result.isError ? null : JSON.parse(result.content[0].text) };
};

describe('MCP over HTTP (app.request)', () => {
  it('requires a valid API token', async () => {
    const none = await rpc('/mcp', 'tools/list', {});
    expect(none.status).toBe(401);
    const cookie = await kit.login('owner');
    const withCookie = await kit.req('/mcp', { method: 'POST', cookie, json: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    expect(withCookie.status).toBe(401);
    expect((await rpc(`/mcp/rz_${'0'.repeat(64)}`, 'tools/list', {})).status).toBe(401);
    expect((await kit.req('/mcp')).status).toBe(405);
    expect((await kit.req('/mcp', { method: 'DELETE' })).status).toBe(405);
  });

  it('lists every tool, with descriptions and schemas', async () => {
    const { token } = kit.token('editor');
    const r = await rpc('/mcp', 'tools/list', {}, token);
    expect(r.status).toBe(200);
    const tools = r.body.result.tools as { name: string; description: string; inputSchema: { type: string } }[];
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
    for (const t of tools) {
      expect(t.description.length).toBeGreaterThan(30);
      expect(t.inputSchema.type).toBe('object');
    }
    expect(tools.find((t) => t.name === 'search_people')!.description).toMatch(/pt-PT/);
  });

  it('create_person then search_people, audited as token:<id>', async () => {
    const { token, id } = kit.token('editor');
    const created = await call('create_person', { given_names: 'Maria da Conceição', surname: 'Inventada', sex: 'F', birth_date: 'ABT 1901' }, token);
    expect(created.isError).toBe(false);
    expect(created.data.birth_date_sort).toBe(19010000);
    const found = await call('search_people', { query: 'conceicao inventada' }, token);
    expect(found.data.map((p: { id: string }) => p.id)).toEqual([created.data.id]);
    expect(kit.repo.audit(1)[0]).toMatchObject({ actor: `token:${id}`, action: 'create', entity_id: created.data.id });
  });

  it('accepts the token in the URL path (Claude.ai custom connectors)', async () => {
    const { token } = kit.token('editor');
    const r = await call('create_person', { given_names: 'Via', surname: 'Caminho' }, '', `/mcp/${token}`);
    expect(r.data.given_names).toBe('Via');
    expect((await kit.req(`/mcp/${token}`)).status).toBe(405);
  });

  it('relationships, kinship, media with absolute URLs, tasks and stats', async () => {
    const { token } = kit.token('editor');
    const child = (await call('create_person', { given_names: 'Rui', sex: 'M' }, token)).data.id;
    const mother = (await call('create_person', { given_names: 'Berta', sex: 'F' }, token)).data.id;
    expect((await call('add_relationship', { person_id: child, relative_id: mother, type: 'parent' }, token)).isError).toBe(false);
    const k = await call('find_relationship', { person_a_id: child, person_b_id: mother }, token);
    expect(k.data.label_pt).toBe('mãe');
    const media = await call('attach_media_base64', { data_base64: PNG.toString('base64'), file_name: 'berta.png', person_id: mother, is_primary: true }, token);
    expect(media.data.url).toMatch(/^https:\/\/raizes\.example\.test\/media\//);
    const detail = await call('get_person', { person_id: child }, token);
    expect(detail.data.parents[0].photo_url).toBe(media.data.url);
    const bad = await call('attach_media_base64', { data_base64: Buffer.from('<html>').toString('base64'), file_name: 'x.png' }, token);
    expect(bad.isError).toBe(true);
    await call('add_note_to_bio', { person_id: mother, markdown: 'Nasceu numa aldeia inventada.' }, token);
    expect((await call('get_person', { person_id: mother }, token)).data.person.bio).toContain('aldeia inventada');
    const task = await call('add_research_task', { title: 'Procurar assento de baptismo', person_id: child }, token);
    await call('update_research_task', { task_id: task.data.id, status: 'done' }, token);
    expect((await call('list_research_tasks', { status: 'done' }, token)).data).toHaveLength(1);
    expect((await call('tree_stats', {}, token)).data.people).toBe(2);
    expect((await call('recent_changes', { limit: 3 }, token)).data).toHaveLength(3);
    expect((await call('export_gedcom', {}, token)).data.gedcom).toContain('Berta');
    const ssrf = await call('attach_media_from_url', { url: 'http://127.0.0.1:9/x.png' }, token);
    expect(ssrf.isError).toBe(true);
    expect(ssrf.text).toMatch(/private address/);
    const missing = await call('get_person', { person_id: 'nope' }, token);
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/search_people/);
  });

  it('viewer tokens can read but not write', async () => {
    const { token } = kit.token('viewer');
    expect((await call('tree_stats', {}, token)).isError).toBe(false);
    const w = await call('create_person', { given_names: 'Não' }, token);
    expect(w.isError).toBe(true);
    expect(w.text).toMatch(/viewer/);
    expect(kit.repo.stats().people).toBe(0);
  });
});

describe('MCP over a real HTTP server', () => {
  let server: ServerType;
  let base: string;
  beforeEach(async () => {
    await new Promise<void>((resolve) => {
      server = serve({ fetch: kit.app.fetch, port: 0, hostname: '127.0.0.1' }, () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => new Promise<void>((r) => server.close(() => r())));

  it('works with the SDK client (Bearer header)', async () => {
    const { token } = kit.token('editor');
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    expect(client.getInstructions()).toMatch(/pt-PT/);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(TOOL_NAMES.length);
    const res = await client.callTool({ name: 'create_person', arguments: { given_names: 'Cliente' } });
    expect(JSON.parse((res.content as { text: string }[])[0]!.text).given_names).toBe('Cliente');
    await client.close();
  });

  it('works with the token in the path', async () => {
    const { token } = kit.token('viewer');
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${token}`)));
    expect((await client.listTools()).tools.length).toBe(TOOL_NAMES.length);
    await client.close();
  });

  it('the stdio proxy re-exposes the remote tools', async () => {
    const { token } = kit.token('editor');
    const remote = await connectRemote(base, token, 'test');
    const proxy = createProxyServer(remote, 'test');
    const [a, b] = InMemoryTransport.createLinkedPair();
    await proxy.connect(a);
    const local = new Client({ name: 'local', version: '1' });
    await local.connect(b);
    expect((await local.listTools()).tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
    const res = await local.callTool({ name: 'create_person', arguments: { given_names: 'Proxy' } });
    expect(JSON.parse((res.content as { text: string }[])[0]!.text).given_names).toBe('Proxy');
    const bad = await local.callTool({ name: 'get_person', arguments: { person_id: 'x' } });
    expect(bad.isError).toBe(true);
    await local.close();
    await remote.close();
  });
});
