import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Kit, PASSWORD, PNG, makeKit } from './app.testkit.js';
import { redactPath } from './app.js';

const SAMPLE = readFileSync(join(import.meta.dirname, '../core/__fixtures__/sample.ged'), 'utf8');

let kit: Kit;
beforeEach(() => {
  kit = makeKit();
});
afterEach(() => kit.cleanup());

async function json<T = any>(res: Response | Promise<Response>): Promise<T> {
  return (await res).json() as Promise<T>;
}

function uploadForm(data: Uint8Array, name: string, fields: Record<string, string> = {}): FormData {
  const f = new FormData();
  f.set('file', new File([new Uint8Array(data)], name));
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

describe('auth', () => {
  it('rejects /api without auth, keeps /healthz open', async () => {
    expect((await kit.req('/api/people')).status).toBe(401);
    expect((await kit.req('/api/stats')).status).toBe(401);
    expect((await kit.req('/api/does-not-exist')).status).toBe(401);
    const h = await kit.req('/healthz');
    expect(h.status).toBe(200);
    expect(await h.json()).toEqual({ status: 'ok', version: 'test' });
  });

  it('login sets an HttpOnly session cookie and /me returns the user', async () => {
    const res = await kit.req('/api/auth/login', { method: 'POST', json: { email: 'OWNER@example.test', password: PASSWORD } });
    expect(res.status).toBe(200);
    expect((await res.json()).user.email).toBe('owner@example.test');
    const set = res.headers.get('set-cookie')!;
    expect(set).toMatch(/^raizes_session=[0-9a-f]{64};/);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Lax/);
    expect(set).not.toMatch(/Secure/);
    const me = await json(kit.req('/api/auth/me', { cookie: set.split(';')[0] }));
    expect(me.user.role).toBe('owner');
    const out = await kit.req('/api/auth/logout', { method: 'POST', cookie: set.split(';')[0] });
    expect(out.status).toBe(200);
    expect((await kit.req('/api/auth/me', { cookie: set.split(';')[0] })).status).toBe(401);
  });

  it('marks the cookie Secure when configured', async () => {
    const k = makeKit({ cookieSecure: true });
    const res = await k.req('/api/auth/login', { method: 'POST', json: { email: k.users.owner.email, password: PASSWORD } });
    expect(res.headers.get('set-cookie')).toMatch(/Secure/);
    k.cleanup();
  });

  it('wrong password is 401, and 10 failures per IP give 429', async () => {
    const bad = (ip: string) =>
      kit.req('/api/auth/login', { method: 'POST', json: { email: kit.users.owner.email, password: 'nope-nope' }, headers: { 'x-forwarded-for': ip } });
    for (let i = 0; i < 10; i++) expect((await bad('203.0.113.7')).status).toBe(401);
    const blocked = await bad('203.0.113.7');
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    // even the right password is refused while blocked
    const good = await kit.req('/api/auth/login', {
      method: 'POST', json: { email: kit.users.owner.email, password: PASSWORD }, headers: { 'x-forwarded-for': '203.0.113.7' },
    });
    expect(good.status).toBe(429);
    // other IPs are unaffected
    expect((await bad('203.0.113.8')).status).toBe(401);
  });

  it('rejects malformed and unknown tokens and cookies', async () => {
    expect((await kit.req('/api/people', { token: 'rz_' + '0'.repeat(64) })).status).toBe(401);
    expect((await kit.req('/api/people', { token: 'garbage' })).status).toBe(401);
    expect((await kit.req('/api/people', { cookie: `raizes_session=${'a'.repeat(64)}` })).status).toBe(401);
  });

  it('refuses cookie writes from a foreign Origin', async () => {
    const cookie = await kit.login('editor');
    const res = await kit.req('http://localhost/api/people', { method: 'POST', cookie, json: {}, headers: { origin: 'https://evil.example' } });
    expect(res.status).toBe(403);
    const ok = await kit.req('http://localhost/api/people', { method: 'POST', cookie, json: {}, headers: { origin: 'http://localhost' } });
    expect(ok.status).toBe(201);
  });

  it('redacts tokens from logged paths', () => {
    expect(redactPath('/mcp/rz_abc')).toBe('/mcp/[redacted]');
    expect(redactPath('/api/people')).toBe('/api/people');
  });
});

describe('roles and tokens', () => {
  it('viewer cannot write, editor can', async () => {
    const viewer = await kit.login('viewer');
    const editor = await kit.login('editor');
    expect((await kit.req('/api/people', { cookie: viewer })).status).toBe(200);
    expect((await kit.req('/api/people', { method: 'POST', cookie: viewer, json: { given_names: 'Ana' } })).status).toBe(403);
    const res = await kit.req('/api/people', { method: 'POST', cookie: editor, json: { given_names: 'Ana' } });
    expect(res.status).toBe(201);
    expect((await kit.req('/api/tokens', { cookie: editor })).status).toBe(403);
    expect((await kit.req('/api/users', { cookie: editor })).status).toBe(403);
  });

  it('token auth works and writes are audited as token:<id>', async () => {
    const { token, id } = kit.token('editor');
    const p = await json(kit.req('/api/people', { method: 'POST', token, json: { given_names: 'Belmira', surname: 'Souto' } }));
    const audit = await json<{ items: { actor: string; entity_id: string }[] }>(kit.req('/api/audit?limit=5', { token }));
    expect(audit.items[0]).toMatchObject({ actor: `token:${id}`, entity_id: p.id });
    // tokens cannot manage tokens, even an owner's
    const owner = kit.token('owner');
    expect((await kit.req('/api/tokens', { token: owner.token })).status).toBe(403);
  });

  it('owner creates, lists and deletes tokens; the plaintext is shown once', async () => {
    const cookie = await kit.login('owner');
    const created = await kit.req('/api/tokens', { method: 'POST', cookie, json: { name: 'Claude' } });
    expect(created.status).toBe(201);
    const t = await created.json();
    expect(t.token).toMatch(/^rz_[0-9a-f]{64}$/);
    const list = await json(kit.req('/api/tokens', { cookie }));
    expect(list.items.map((x: { name: string }) => x.name)).toContain('Claude');
    expect(JSON.stringify(list)).not.toContain(t.token);
    expect((await kit.req('/api/stats', { token: t.token })).status).toBe(200);
    expect((await kit.req(`/api/tokens/${t.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await kit.req('/api/stats', { token: t.token })).status).toBe(401);
  });

  it('owner manages users; a generated password is returned once', async () => {
    const cookie = await kit.login('owner');
    const res = await kit.req('/api/users', { method: 'POST', cookie, json: { email: 'nova@example.test', role: 'editor', name: 'Nova' } });
    expect(res.status).toBe(201);
    const { user, password } = await res.json();
    expect(user.role).toBe('editor');
    expect(password).toHaveLength(20);
    const login = await kit.req('/api/auth/login', { method: 'POST', json: { email: 'nova@example.test', password } });
    expect(login.status).toBe(200);
    const users = await json(kit.req('/api/users', { cookie }));
    expect(users.items).toHaveLength(4);
    const withPw = await json(kit.req('/api/users', { method: 'POST', cookie, json: { email: 'x@example.test', role: 'viewer', password: 'longenough1' } }));
    expect(withPw.password).toBeUndefined();
    expect((await kit.req(`/api/users/${kit.users.owner.id}`, { method: 'DELETE', cookie })).status).toBe(400);
    const patched = await json(kit.req(`/api/users/${user.id}`, { method: 'PATCH', cookie, json: { role: 'viewer' } }));
    expect(patched.user.role).toBe('viewer');
  });
});

describe('people, families, kinship', () => {
  it('people CRUD round trip', async () => {
    const cookie = await kit.login('editor');
    const created = await json(kit.req('/api/people', {
      method: 'POST', cookie, json: { given_names: 'Joaquina', surname: 'Arvoredo', sex: 'F', birth_date: '12 MAR 1890' },
    }));
    expect(created.birth_date_sort).toBe(18900312);
    const list = await json(kit.req('/api/people?q=arvoredo', { cookie }));
    expect(list.total).toBe(1);
    expect(list.items[0].display_name).toBe('Joaquina Arvoredo');
    const patched = await json(kit.req(`/api/people/${created.id}`, { method: 'PATCH', cookie, json: { birth_place: 'Vila Inventada' } }));
    expect(patched.birth_place).toBe('Vila Inventada');
    const detail = await json(kit.req(`/api/people/${created.id}`, { cookie }));
    expect(detail.person.given_names).toBe('Joaquina');
    expect(detail.parents).toEqual([]);
    expect((await kit.req(`/api/people/${created.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await kit.req(`/api/people/${created.id}`, { cookie })).status).toBe(404);
    expect((await json(kit.req('/api/people', { cookie }))).total).toBe(0);
  });

  it('validates bodies with 400s', async () => {
    const cookie = await kit.login('editor');
    const bad = await kit.req('/api/people', { method: 'POST', cookie, json: { sex: 'X' } });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/sex/);
    expect((await kit.req('/api/people', { method: 'POST', cookie, json: { nope: 1 } })).status).toBe(400);
    expect((await kit.req('/api/people', { method: 'POST', cookie, body: '{', headers: { 'content-type': 'application/json' } })).status).toBe(400);
    expect((await kit.req('/api/people/missing', { method: 'PATCH', cookie, json: {} })).status).toBe(404);
  });

  it('relationships: type is what relative_id is to person_id; kinship returns labels', async () => {
    const cookie = await kit.login('editor');
    const mk = async (given_names: string, sex: string) => (await json(kit.req('/api/people', { method: 'POST', cookie, json: { given_names, surname: 'Teste', sex } }))).id as string;
    const child = await mk('Rui', 'M');
    const father = await mk('Abel', 'M');
    const mother = await mk('Berta', 'F');
    const sister = await mk('Clara', 'F');
    const r1 = await kit.req('/api/relationships', { method: 'POST', cookie, json: { person_id: child, relative_id: father, type: 'parent' } });
    expect(r1.status).toBe(201);
    await kit.req('/api/relationships', { method: 'POST', cookie, json: { person_id: child, relative_id: mother, type: 'parent' } });
    await kit.req('/api/relationships', { method: 'POST', cookie, json: { person_id: mother, relative_id: sister, type: 'child' } });
    const detail = await json(kit.req(`/api/people/${child}`, { cookie }));
    expect(detail.parents.map((p: { id: string }) => p.id).sort()).toEqual([father, mother].sort());
    expect(detail.siblings.map((p: { id: string }) => p.id)).toContain(sister);

    const k = await json(kit.req(`/api/kinship?a=${child}&b=${father}`, { cookie }));
    expect(k.kind).toBe('blood');
    expect(k.label_pt).toBe('pai');
    const k2 = await json(kit.req(`/api/kinship?a=${child}&b=${sister}`, { cookie }));
    expect(k2.label_pt).toBe('irmã');
    expect((await kit.req(`/api/kinship?a=${child}`, { cookie })).status).toBe(400);
    expect((await kit.req(`/api/kinship?a=${child}&b=nobody`, { cookie })).status).toBe(404);

    const tree = await json(kit.req(`/api/people/${child}/tree?up=2&down=0`, { cookie }));
    expect(tree.root_id).toBe(child);
    expect(tree.people.length).toBeGreaterThanOrEqual(3);

    const removed = await json(kit.req(`/api/relationships?person_id=${child}&relative_id=${father}`, { method: 'DELETE', cookie }));
    expect(removed.removed).toBe(1);
    // still the mother's partner, so no longer a blood parent
    expect((await json(kit.req(`/api/kinship?a=${child}&b=${father}`, { cookie }))).kind).not.toBe('blood');
    expect((await kit.req('/api/relationships', { method: 'POST', cookie, json: { person_id: child, relative_id: child, type: 'parent' } })).status).toBe(400);
  });

  it('families, events, sources, citations and tasks', async () => {
    const cookie = await kit.login('editor');
    const a = (await json(kit.req('/api/people', { method: 'POST', cookie, json: { given_names: 'Ana' } }))).id;
    const b = (await json(kit.req('/api/people', { method: 'POST', cookie, json: { given_names: 'Bruno' } }))).id;
    const c = (await json(kit.req('/api/people', { method: 'POST', cookie, json: { given_names: 'Carla' } }))).id;
    const fam = await json(kit.req('/api/families', { method: 'POST', cookie, json: { partner1_id: b, partner2_id: a, kind: 'married' } }));
    await kit.req(`/api/families/${fam.id}/children`, { method: 'POST', cookie, json: { child_id: c } });
    expect((await json(kit.req(`/api/families/${fam.id}`, { cookie }))).children[0].child_id).toBe(c);
    const ev = await json(kit.req('/api/events', { method: 'POST', cookie, json: { person_id: c, type: 'BAPM', date: '3 ABR 1920' } }));
    expect(ev.date_sort).toBe(19200403);
    expect((await json(kit.req(`/api/events/${ev.id}`, { method: 'PATCH', cookie, json: { place: 'Igreja Matriz' } }))).place).toBe('Igreja Matriz');
    const src = await json(kit.req('/api/sources', { method: 'POST', cookie, json: { title: 'Registo de baptismos' } }));
    const cit = await json(kit.req('/api/citations', { method: 'POST', cookie, json: { source_id: src.id, event_id: ev.id, page: 'fl. 12' } }));
    expect((await json(kit.req('/api/sources', { cookie }))).items).toHaveLength(1);
    const task = await json(kit.req('/api/tasks', { method: 'POST', cookie, json: { title: 'Procurar assento', person_id: c } }));
    expect((await json(kit.req(`/api/tasks/${task.id}`, { method: 'PATCH', cookie, json: { status: 'done' } }))).status).toBe('done');
    expect((await json(kit.req('/api/tasks?status=done', { cookie }))).items).toHaveLength(1);
    expect((await kit.req(`/api/citations/${cit.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await kit.req(`/api/families/${fam.id}/children/${c}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await kit.req(`/api/events/${ev.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await kit.req(`/api/families/${fam.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    const stats = await json(kit.req('/api/stats', { cookie }));
    expect(stats.people).toBe(3);
  });

  it('duplicates and merge', async () => {
    const cookie = await kit.login('editor');
    const a = (await json(kit.req('/api/people', { method: 'POST', cookie, json: { given_names: 'Ermelinda', surname: 'Cova', birth_date: '1900' } }))).id;
    const b = (await json(kit.req('/api/people', { method: 'POST', cookie, json: { given_names: 'Ermelinda', surname: 'Cova', birth_place: 'Lugar' } }))).id;
    const d = await json(kit.req(`/api/people/${a}/duplicates`, { cookie }));
    expect(d.items.map((x: { id: string }) => x.id)).toEqual([b]);
    const merged = await json(kit.req(`/api/people/${a}/merge/${b}`, { method: 'POST', cookie }));
    expect(merged.birth_place).toBe('Lugar');
    expect((await json(kit.req('/api/people', { cookie }))).total).toBe(1);
  });
});

describe('media', () => {
  it('upload, serve to authed users only, dedupe, link and delete', async () => {
    const cookie = await kit.login('editor');
    const p = (await json(kit.req('/api/people', { method: 'POST', cookie, json: { given_names: 'Foto' } }))).id;
    const res = await kit.req('/api/media', { method: 'POST', cookie, body: uploadForm(PNG, 'retrato.png', { person_id: p, is_primary: '1', title: 'Retrato' }) });
    expect(res.status).toBe(201);
    const m = await res.json();
    expect(m.mime).toBe('image/png');
    expect(m.url).toMatch(/^\/media\/[0-9a-f]{2}\/[0-9a-f]{64}\.png$/);
    expect(m.file_name.startsWith(m.sha256.slice(0, 2) + '/')).toBe(true);

    const file = await kit.req(m.url, { cookie });
    expect(file.status).toBe(200);
    expect(file.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(file.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await kit.req(m.url)).status).toBe(401);
    const { token } = kit.token('viewer');
    expect((await kit.req(m.url, { token })).status).toBe(200);
    expect((await kit.req(m.url, { cookie, headers: { 'if-none-match': `"${m.sha256}"` } })).status).toBe(304);

    const again = await json(kit.req('/api/media', { method: 'POST', cookie, body: uploadForm(PNG, 'copia.png') }));
    expect(again.id).toBe(m.id);
    const detail = await json(kit.req(`/api/people/${p}`, { cookie }));
    expect(detail.person.primary_media_id).toBe(m.id);
    expect((await json(kit.req(`/api/media?person_id=${p}`, { cookie }))).items).toHaveLength(1);
    expect((await json(kit.req(`/api/media/${m.id}`, { method: 'PATCH', cookie, json: { place: 'Porto' } }))).place).toBe('Porto');
    expect((await json(kit.req(`/api/media/${m.id}/links?person_id=${p}`, { method: 'DELETE', cookie }))).removed).toBe(1);
    expect((await json(kit.req(`/api/media/${m.id}/links`, { method: 'POST', cookie, json: { person_id: p } }))).links).toHaveLength(1);
    expect((await kit.req(`/api/media/${m.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await kit.req(m.url, { cookie })).status).toBe(404);
  });

  it('rejects path traversal and unknown files', async () => {
    const cookie = await kit.login('viewer');
    for (const p of ['/media/../raizes.db', '/media/..%2f..%2fetc%2fpasswd', '/media/%2e%2e/%2e%2e/etc/passwd', '/media/ab/../../x', `/media/ab/${'a'.repeat(64)}.png`]) {
      const res = await kit.req(p, { cookie });
      expect(res.status, p).toBeGreaterThanOrEqual(400);
      expect(res.status, p).not.toBe(200);
    }
  });

  it('rejects unsupported types and viewers', async () => {
    const editor = await kit.login('editor');
    const html = await kit.req('/api/media', { method: 'POST', cookie: editor, body: uploadForm(strToU8('<script>alert(1)</script>'), 'x.png') });
    expect(html.status).toBe(415);
    const viewer = await kit.login('viewer');
    expect((await kit.req('/api/media', { method: 'POST', cookie: viewer, body: uploadForm(PNG, 'a.png') })).status).toBe(403);
  });
});

describe('import and export', () => {
  it('imports a GEDCOM and exports it back', async () => {
    const cookie = await kit.login('editor');
    const res = await kit.req('/api/import', { method: 'POST', cookie, body: uploadForm(strToU8(SAMPLE), 'sample.ged', { download_remote: '0' }) });
    expect(res.status).toBe(200);
    const report = await res.json();
    expect(report.created).toBeGreaterThan(3);
    const list = await json(kit.req('/api/people?q=Fortunato', { cookie }));
    expect(list.total).toBe(1);
    const audit = await json(kit.req('/api/audit?limit=1', { cookie }));
    expect(audit.items[0].actor).toBe('import:sample.ged');

    const ged = await kit.req('/api/export.ged', { cookie });
    expect(ged.status).toBe(200);
    expect(ged.headers.get('content-disposition')).toMatch(/attachment; filename="raizes-.*\.ged"/);
    const text = await ged.text();
    expect(text).toMatch(/^0 HEAD/);
    expect(text).toContain('Fortunato /Valadares/');
    expect((await kit.req('/api/export.ged')).status).toBe(401);
    expect((await kit.req('/api/export.zip')).status).toBe(401);
  });

  it('imports a ZIP with media and exports a ZIP with tree.ged + media/', async () => {
    const cookie = await kit.login('editor');
    const ged = [
      '0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
      '0 @I1@ INDI', '1 NAME Teodora /Lameira/', '1 SEX F', '1 OBJE', '2 FILE fotos\\teodora.png', '2 FORM png',
      '0 TRLR', '',
    ].join('\n');
    const zip = zipSync({ 'export/tree.ged': strToU8(ged), 'export/fotos/teodora.png': PNG });
    const res = await kit.req('/api/import', { method: 'POST', cookie, body: uploadForm(zip, 'arvore.zip') });
    expect(res.status).toBe(200);
    const report = await res.json();
    expect(report.media_imported).toBe(1);
    expect(report.media_missing).toBe(0);
    const media = await json(kit.req('/api/media', { cookie }));
    expect(media.items).toHaveLength(1);
    const served = await kit.req(media.items[0].url, { cookie });
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true);

    const out = await kit.req('/api/export.zip', { cookie });
    expect(out.status).toBe(200);
    expect(out.headers.get('content-type')).toBe('application/zip');
    const files = unzipSync(new Uint8Array(await out.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['tree.ged', `media/${media.items[0].file_name}`]);
    expect(Buffer.from(files[`media/${media.items[0].file_name}`]!).equals(PNG)).toBe(true);
    expect(new TextDecoder().decode(files['tree.ged'])).toContain(`FILE media/${media.items[0].file_name}`);
  });

  it('downloads http media referenced by the GEDCOM unless download_remote=0', async () => {
    const k = makeKit({ allowPrivateUrls: true });
    const server: Server = createServer((req, res) => {
      if (req.url === '/foto.png') return void res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/foto.png`;
    try {
      const cookie = await k.login('editor');
      const ged = ['0 HEAD', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Remota /Web/', '1 OBJE', `2 FILE ${url}`, '0 TRLR', ''].join('\n');
      const off = await json(k.req('/api/import', { method: 'POST', cookie, body: uploadForm(strToU8(ged), 'a.ged', { download_remote: '0' }) }));
      expect(off.media_imported).toBe(0);
      const on = await json(k.req('/api/import', { method: 'POST', cookie, body: uploadForm(strToU8(ged), 'a.ged') }));
      expect(on.media_imported).toBe(1);
    } finally {
      server.close();
      k.cleanup();
    }
  });

  it('refuses private addresses by default', async () => {
    const cookie = await kit.login('editor');
    const ged = ['0 HEAD', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Privada /Rede/', '1 OBJE', '2 FILE http://127.0.0.1:9/x.png', '0 TRLR', ''].join('\n');
    const r = await json(kit.req('/api/import', { method: 'POST', cookie, body: uploadForm(strToU8(ged), 'a.ged') }));
    expect(r.media_imported).toBe(0);
    expect(r.warnings.join(' ')).toMatch(/private address/);
  });

  it('rejects files that are not GEDCOM', async () => {
    const cookie = await kit.login('editor');
    const r = await kit.req('/api/import', { method: 'POST', cookie, body: uploadForm(strToU8('hello'), 'x.ged') });
    expect(r.status).toBe(400);
  });
});
