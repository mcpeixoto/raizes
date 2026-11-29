import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Repo, openDb } from '../core/index.js';
import { runCli } from './cli.js';
import { serveWeb } from './static.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'raizes-cli-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('cli user:create', () => {
  it('creates the first user as owner with a generated password printed once', () => {
    const out: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((m: string) => void out.push(m));
    expect(runCli(['user:create', '--email', 'avo@example.test', '--name', 'Avó'], { DATA_DIR: dir })).toBe(0);
    const pw = out.join('\n').match(/Password \(shown once\): (\S+)/)![1]!;
    expect(pw).toHaveLength(20);
    const db = openDb(join(dir, 'raizes.db'));
    const repo = new Repo(db);
    expect(repo.verifyPassword('avo@example.test', pw)?.role).toBe('owner');
    db.close();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(runCli(['user:create', '--email', 'avo@example.test'], { DATA_DIR: dir })).toBe(1);
    out.length = 0;
    expect(runCli(['user:create', '--email', 'neto@example.test', '--password', 'secret-pass-1'], { DATA_DIR: dir })).toBe(0);
    expect(out.join('\n')).not.toMatch(/Password/);
    expect(out.join('\n')).toMatch(/viewer/);
    expect(runCli(['user:create', '--email', 'x@example.test', '--role', 'god'], { DATA_DIR: dir })).toBe(1);
  });
});

describe('serveWeb', () => {
  it('serves files with an SPA fallback, never outside dist', async () => {
    const dist = join(dir, 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Raízes</title>');
    writeFileSync(join(dist, 'assets', 'app-abc.js'), 'console.log(1)');
    writeFileSync(join(dir, 'secret.txt'), 'nope');
    const app = new Hono();
    serveWeb(app, dist);
    const js = await app.request('/assets/app-abc.js');
    expect(js.headers.get('cache-control')).toMatch(/immutable/);
    expect(await js.text()).toBe('console.log(1)');
    expect(await (await app.request('/pessoa/123')).text()).toContain('<title>Raízes</title>');
    expect((await app.request('/%2e%2e/secret.txt')).status).toBe(404);
    expect((await app.request('/api/whatever')).status).toBe(404);
  });

  it('says the UI is not built when web/dist is missing', async () => {
    const app = new Hono();
    serveWeb(app, join(dir, 'missing'));
    const res = await app.request('/');
    expect(res.status).toBe(503);
    expect(await res.text()).toMatch(/not built/);
  });
});
