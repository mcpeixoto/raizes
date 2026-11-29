// Shared setup for server and MCP tests: an app over an in-memory database and a temp data dir.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Db, type Role, Repo, openDb } from '../core/index.js';
import { type AppOptions, createApp } from './app.js';

export const PASSWORD = 'correct-horse-battery';

export interface Kit {
  app: ReturnType<typeof createApp>;
  db: Db;
  dataDir: string;
  repo: Repo;
  users: Record<Role, { id: string; email: string }>;
  cleanup: () => void;
  login: (role: Role) => Promise<string>;
  /** Fetch through the app with JSON helpers. */
  req: (path: string, init?: RequestInit & { cookie?: string; token?: string; json?: unknown }) => Promise<Response>;
  token: (role: Role) => { token: string; id: string };
}

export function makeKit(extra: Partial<AppOptions> = {}): Kit {
  const db = openDb(':memory:');
  const dataDir = mkdtempSync(join(tmpdir(), 'raizes-test-'));
  const app = createApp({ db, dataDir, version: 'test', trustProxy: true, ...extra });
  const repo = new Repo(db, 'test');
  const users = {} as Kit['users'];
  for (const role of ['owner', 'editor', 'viewer'] as const) {
    const u = repo.createUser({ email: `${role}@example.test`, password: PASSWORD, role, name: role });
    users[role] = { id: u.id, email: u.email };
  }
  const req: Kit['req'] = (path, init = {}) => {
    const headers = new Headers(init.headers);
    if (init.cookie) headers.set('cookie', init.cookie);
    if (init.token) headers.set('authorization', `Bearer ${init.token}`);
    let body = init.body;
    if (init.json !== undefined) {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(init.json);
    }
    return Promise.resolve(app.request(path, { ...init, headers, body }));
  };
  const login = async (role: Role) => {
    const res = await req('/api/auth/login', { method: 'POST', json: { email: users[role].email, password: PASSWORD } });
    if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
    const set = res.headers.get('set-cookie')!;
    return set.split(';')[0]!;
  };
  const token = (role: Role) => {
    const { token, record } = repo.createToken(users[role].id, `${role} token`);
    return { token, id: record.id };
  };
  return { app, db, dataDir, repo, users, login, req, token, cleanup: () => rmSync(dataDir, { recursive: true, force: true }) };
}

/** A 1x1 PNG. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
