import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Kit, makeKit } from './app.testkit.js';
import { redactPath } from './app.js';

let kit: Kit;
beforeEach(() => {
  kit = makeKit();
});
afterEach(() => kit.cleanup());

async function json<T = any>(res: Response | Promise<Response>): Promise<T> {
  return (await res).json() as Promise<T>;
}

async function invite(cookie: string, body: Record<string, unknown> = { role: 'viewer', name: 'Leonor Brás' }) {
  const res = await kit.req('http://localhost/api/invites', { method: 'POST', cookie, json: body });
  expect(res.status).toBe(201);
  const out = await json<{ invite: { id: string }; url: string }>(res);
  return { ...out, token: out.url.split('/convite/')[1]! };
}

describe('invites (owner)', () => {
  it('creates, lists and revokes; the link uses the request origin or PUBLIC_URL', async () => {
    const cookie = await kit.login('owner');
    const a = await invite(cookie, { role: 'editor', name: 'Leonor Brás', email: 'leonor@example.test', days: 3 });
    expect(a.url).toMatch(/^http:\/\/localhost\/convite\/[A-Za-z0-9_-]{43}$/);
    const list = await json(kit.req('/api/invites', { cookie }));
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ id: a.invite.id, role: 'editor', name: 'Leonor Brás', email: 'leonor@example.test', used_at: null });
    expect(JSON.stringify(list)).not.toContain(a.token);
    expect(list.items[0]).not.toHaveProperty('token_hash');
    expect((await kit.req(`/api/invites/${a.invite.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await json(kit.req('/api/invites', { cookie }))).items).toHaveLength(0);
    expect((await kit.req(`/api/public/invites/${a.token}`)).status).toBe(404);

    const k2 = makeKit({ publicUrl: 'https://arvore.example.test' });
    try {
      const c2 = await k2.login('owner');
      const res = await k2.req('/api/invites', { method: 'POST', cookie: c2, json: { role: 'viewer' } });
      expect((await json(res)).url).toMatch(/^https:\/\/arvore\.example\.test\/convite\//);
    } finally {
      k2.cleanup();
    }
  });

  it('refuses owner invites, viewers, editors, API tokens and anonymous callers', async () => {
    const owner = await kit.login('owner');
    expect((await kit.req('/api/invites', { method: 'POST', cookie: owner, json: { role: 'owner' } })).status).toBe(400);
    for (const role of ['viewer', 'editor'] as const) {
      const cookie = await kit.login(role);
      expect((await kit.req('/api/invites', { cookie })).status).toBe(403);
      expect((await kit.req('/api/invites', { method: 'POST', cookie, json: { role: 'viewer' } })).status).toBe(403);
    }
    expect((await kit.req('/api/invites', { token: kit.token('owner').token })).status).toBe(403);
    expect((await kit.req('/api/invites')).status).toBe(401);
    expect((await kit.req('/api/invites', { method: 'POST', json: { role: 'viewer' } })).status).toBe(401);
  });
});

describe('invites (public)', () => {
  it('peeks, accepts with the invite role and a session, then refuses a second use', async () => {
    const owner = await kit.login('owner');
    await kit.req('http://localhost/api/settings', { method: 'PATCH', cookie: owner, json: { tree_name: 'Família Brás' } });
    const { token, invite: inv } = await invite(owner, { role: 'editor', name: 'Leonor Brás' });

    const peek = await kit.req(`/api/public/invites/${token}`);
    expect(peek.status).toBe(200);
    expect(await peek.json()).toEqual({ name: 'Leonor Brás', email: null, role: 'editor', invited_by: 'owner', tree_name: 'Família Brás' });

    const res = await kit.req(`http://localhost/api/public/invites/${token}/accept`, {
      method: 'POST', json: { email: 'leonor@example.test', name: 'Leonor', password: 'raiz-de-oliveira' },
    });
    expect(res.status).toBe(201);
    const { user } = await json(res);
    expect(user).toMatchObject({ email: 'leonor@example.test', name: 'Leonor', role: 'editor' });
    const set = res.headers.get('set-cookie')!;
    expect(set).toMatch(/raizes_session=[0-9a-f]{64}/);
    expect(set).toMatch(/HttpOnly/i);
    const me = await json(kit.req('/api/auth/me', { cookie: set.split(';')[0] }));
    expect(me.user.id).toBe(user.id);
    expect((await kit.req('/api/people', { method: 'POST', cookie: set.split(';')[0], json: {} })).status).toBe(201);

    const again = await kit.req(`/api/public/invites/${token}/accept`, {
      method: 'POST', json: { email: 'outra@example.test', password: 'raiz-de-oliveira' },
    });
    expect(again.status).toBe(404);
    expect((await kit.req(`/api/public/invites/${token}`)).status).toBe(404);
    const listed = (await json(kit.req('/api/invites', { cookie: owner }))).items[0];
    expect(listed).toMatchObject({ id: inv.id, used_by: user.id });

    const audit = JSON.stringify(await json(kit.req('/api/audit?limit=200', { cookie: owner })));
    expect(audit).toContain('invite');
    expect(audit).not.toContain(token);
  });

  it('404s for unknown, malformed and expired tokens', async () => {
    const owner = await kit.login('owner');
    const { token, invite: inv } = await invite(owner);
    kit.db.prepare('UPDATE invite SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), inv.id);
    for (const t of [token, 'A'.repeat(43), 'not-a-token']) {
      expect((await kit.req(`/api/public/invites/${t}`)).status).toBe(404);
      const res = await kit.req(`/api/public/invites/${t}/accept`, { method: 'POST', json: { email: 'x@example.test', password: 'raiz-de-oliveira' } });
      expect(res.status).toBe(404);
    }
    expect(kit.repo.getUserByEmail('x@example.test')).toBeNull();
  });

  it('validates the body and refuses a taken email or a foreign Origin', async () => {
    const owner = await kit.login('owner');
    const { token } = await invite(owner);
    const post = (json: unknown, headers: Record<string, string> = {}) =>
      kit.req(`http://localhost/api/public/invites/${token}/accept`, { method: 'POST', json, headers });
    expect((await post({ email: 'novo@example.test', password: 'curta' })).status).toBe(400);
    expect((await post({ email: kit.users.viewer.email, password: 'raiz-de-oliveira' })).status).toBe(409);
    expect((await post({ email: 'novo@example.test', password: 'raiz-de-oliveira' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await kit.req(`/api/public/invites/${token}`)).status).toBe(200);
  });

  it('rate-limits bad tokens per IP without touching login', async () => {
    const bad = (ip: string) => kit.req(`/api/public/invites/${'B'.repeat(43)}`, { headers: { 'x-forwarded-for': ip } });
    for (let i = 0; i < 10; i++) expect((await bad('203.0.113.9')).status).toBe(404);
    const blocked = await bad('203.0.113.9');
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    const owner = await kit.login('owner');
    const { token } = await invite(owner);
    expect((await kit.req(`/api/public/invites/${token}`, { headers: { 'x-forwarded-for': '203.0.113.9' } })).status).toBe(429);
    expect((await kit.req(`/api/public/invites/${token}`, { headers: { 'x-forwarded-for': '203.0.113.10' } })).status).toBe(200);
  });

  it('redacts invite tokens from logged paths', () => {
    expect(redactPath('/api/public/invites/abc/accept')).toBe('/api/public/invites/[redacted]/accept');
    expect(redactPath('/convite/abc')).toBe('/convite/[redacted]');
  });
});
