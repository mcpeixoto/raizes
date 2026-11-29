import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, buildUrl, setUnauthorizedHandler } from './client';
import { mockFetch } from '../test/fixtures';

afterEach(() => setUnauthorizedHandler(() => {}));

describe('buildUrl', () => {
  it('adds query params and drops empty ones', () => {
    expect(buildUrl('/api/people', { q: 'Ana Maria', limit: 10, offset: 0, x: undefined, y: '' })).toBe('/api/people?q=Ana+Maria&limit=10&offset=0');
    expect(buildUrl('/api/stats')).toBe('/api/stats');
  });
});

describe('api', () => {
  it('builds endpoint URLs and sends JSON with credentials', async () => {
    const seen: RequestInit[] = [];
    globalThis.fetch = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      seen.push(init!);
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    await api.tree('p 1', 3, 1);
    await api.kinship('a', 'b');
    await api.addRelationship('p1', 'p2', 'parent');
    const urls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(['/api/people/p%201/tree?up=3&down=1', '/api/kinship?a=a&b=b', '/api/relationships']);
    expect(seen.every((i) => i.credentials === 'include')).toBe(true);
    expect(seen[2].method).toBe('POST');
    expect(JSON.parse(seen[2].body as string)).toEqual({ person_id: 'p1', relative_id: 'p2', type: 'parent' });
  });

  it('sends multipart for uploads with the primary flag', async () => {
    const calls = mockFetch({ 'POST /api/media': { id: 'm1' } });
    await api.uploadMedia(new File(['x'], 'a.jpg', { type: 'image/jpeg' }), { person_id: 'p1', is_primary: true });
    const form = calls[0].body as FormData;
    expect(form.get('person_id')).toBe('p1');
    expect(form.get('is_primary')).toBe('true');
    expect((form.get('file') as File).name).toBe('a.jpg');
  });

  it('redirects on 401 and throws ApiError', async () => {
    const onUnauth = vi.fn();
    setUnauthorizedHandler(onUnauth);
    mockFetch({ 'GET /api/stats': new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }) });
    await expect(api.stats()).rejects.toMatchObject({ status: 401, message: 'unauthorized' });
    expect(onUnauth).toHaveBeenCalledTimes(1);
  });

  it('does not redirect when the login itself fails', async () => {
    const onUnauth = vi.fn();
    setUnauthorizedHandler(onUnauth);
    mockFetch({ 'POST /api/auth/login': new Response('{"error":"bad"}', { status: 401 }) });
    await expect(api.login('a@b.c', 'x')).rejects.toBeInstanceOf(ApiError);
    expect(onUnauth).not.toHaveBeenCalled();
  });

  it('accepts list endpoints as bare arrays or {items}', async () => {
    mockFetch({ 'GET /api/media': { items: [{ id: 'm1' }] }, 'GET /api/audit': [{ id: 1 }] });
    expect(await api.listMedia()).toEqual([{ id: 'm1' }]);
    expect(await api.audit()).toEqual([{ id: 1 }]);
  });
});
