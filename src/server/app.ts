// The Hono application: auth, REST API, media files and the MCP endpoint. No listening here
// (see main.ts), so tests drive it with app.request() against an in-memory database.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { ZodError, z } from 'zod';
import {
  type Db, type Media, type Role, type User, ConflictError, INVITE_MIN_PASSWORD, INVITE_TOKEN_RE, NotFoundError, Repo, SESSION_DAYS,
  exportGedcom, relationship,
} from '../core/index.js';
import { mountMcp } from '../mcp/http.js';
import { INLINE_MIME, MAX_MEDIA_BYTES, MEDIA_FILE_RE, MediaError, ingestMedia } from './media.js';
import { generatePassword } from './passwords.js';
import {
  childRelationSchema, citationSchema, eventSchema, familyCreateSchema, familyPatchSchema, idSchema, peopleSortSchema,
  personSchema, roleSchema, settingsPatchSchema, sourceSchema, taskPatchSchema, taskSchema, taskStatusSchema,
} from './schemas.js';
import { runImport } from './transfer.js';
import { exportZipStream } from './transfer.js';
import type { DownloadOptions } from './media.js';

export const SESSION_COOKIE = 'raizes_session';
export const LOGIN_MAX_FAILURES = 10;
export const LOGIN_WINDOW_MS = 15 * 60_000;

export interface AppOptions {
  db: Db;
  dataDir: string;
  version: string;
  /** Public base URL used for absolute links (MCP media URLs); defaults to the request origin. */
  publicUrl?: string | null;
  cookieSecure?: boolean;
  /** Read the client IP from X-Forwarded-For / X-Real-IP. */
  trustProxy?: boolean;
  /** Allow downloads from private/loopback addresses (tests only). */
  allowPrivateUrls?: boolean;
  /** Log one line per request (paths only, tokens redacted). */
  log?: boolean;
  importMaxBytes?: number;
  /** Exposed by GET /api/public/config so the web app can show its landing page. */
  landingEnabled?: boolean;
}

export const REPO_URL = 'https://github.com/mcpeixoto/raizes';

export interface AuthInfo {
  user: User;
  /** Set when the request authenticated with an API token. */
  tokenId: string | null;
  sessionId: string | null;
}

export type AppEnv = { Variables: { repo: Repo; auth: AuthInfo } };

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };
const SESSION_RE = /^[0-9a-f]{64}$/;
export const TOKEN_RE = /^rz_[0-9a-f]{64}$/;

function fail(status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429, error: string): never {
  throw new HTTPException(status, { res: Response.json({ error }, { status }) });
}

async function jsonBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    fail(400, 'request body must be JSON');
  }
  return schema.parse(raw);
}

function intParam(v: string | undefined, dflt: number, min: number, max: number): number {
  if (v === undefined || v === '') return dflt;
  const n = Number(v);
  if (!Number.isFinite(n)) fail(400, `invalid number: ${v}`);
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function optInt(v: string | undefined, name: string): number | undefined {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (!Number.isInteger(n)) fail(400, `${name} must be a whole number`);
  return n;
}

function optBool(v: string | undefined, name: string): boolean | undefined {
  if (v === undefined || v === '') return undefined;
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  fail(400, `${name} must be true or false`);
}

function formString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

function truthy(v: string | undefined, dflt: boolean): boolean {
  if (v === undefined) return dflt;
  return ['1', 'true', 'on', 'yes'].includes(v.toLowerCase());
}

/** Path for logs: no query string and no token in /mcp/<token>. */
export function redactPath(path: string): string {
  return path
    .replace(/^\/mcp\/[^/]+/, '/mcp/[redacted]')
    .replace(/^\/api\/public\/invites\/[^/]+/, '/api/public/invites/[redacted]')
    .replace(/^\/convite\/[^/]+/, '/convite/[redacted]');
}

/** Failed logins per client IP, in memory. */
class LoginLimiter {
  private hits = new Map<string, { count: number; since: number }>();
  blocked(ip: string): number | null {
    const h = this.hits.get(ip);
    if (!h) return null;
    const left = h.since + LOGIN_WINDOW_MS - Date.now();
    if (left <= 0) {
      this.hits.delete(ip);
      return null;
    }
    return h.count >= LOGIN_MAX_FAILURES ? Math.ceil(left / 1000) : null;
  }
  fail(ip: string): void {
    const h = this.hits.get(ip);
    if (!h || h.since + LOGIN_WINDOW_MS <= Date.now()) this.hits.set(ip, { count: 1, since: Date.now() });
    else h.count++;
    if (this.hits.size > 10_000) {
      for (const [k, v] of this.hits) if (v.since + LOGIN_WINDOW_MS <= Date.now()) this.hits.delete(k);
    }
  }
  reset(ip: string): void {
    this.hits.delete(ip);
  }
}

export function clientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    // The right-most X-Forwarded-For entry is the one our own proxy added.
    const xff = c.req.header('x-forwarded-for');
    if (xff) return xff.split(',').map((s) => s.trim()).filter(Boolean).pop() ?? 'unknown';
    const real = c.req.header('x-real-ip');
    if (real) return real.trim();
  }
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? 'unknown';
}

export function createApp(opts: AppOptions): Hono<AppEnv> {
  const { db, version } = opts;
  const mediaDir = join(opts.dataDir, 'media');
  const base = new Repo(db, 'system');
  const limiter = new LoginLimiter();
  // Separate budget so guessing invite links cannot lock the family out of logging in, and vice versa.
  const inviteLimiter = new LoginLimiter();
  const download: DownloadOptions = { allowPrivate: !!opts.allowPrivateUrls };
  const trustProxy = opts.trustProxy ?? false;
  const app = new Hono<AppEnv>();

  if (opts.log) {
    app.use('*', async (c, next) => {
      const t = Date.now();
      await next();
      console.log(`${c.req.method} ${redactPath(c.req.path)} ${c.res.status} ${Date.now() - t}ms`);
    });
  }

  app.use('*', secureHeaders({ crossOriginResourcePolicy: 'same-origin', referrerPolicy: 'same-origin' }));

  const small = bodyLimit({ maxSize: 2 * 1024 * 1024, onError: () => fail(413, 'request body too large') });
  const mediaLimit = bodyLimit({ maxSize: MAX_MEDIA_BYTES + 1024 * 1024, onError: () => fail(413, 'file larger than 50 MB') });
  const importLimit = bodyLimit({ maxSize: opts.importMaxBytes ?? 2 * 1024 * 1024 * 1024, onError: () => fail(413, 'import file too large') });
  const mcpLimit = bodyLimit({ maxSize: 80 * 1024 * 1024, onError: () => fail(413, 'request body too large') });
  app.use('*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    const p = c.req.path;
    if (p === '/api/media') return mediaLimit(c, next);
    if (p === '/api/import') return importLimit(c, next);
    if (p === '/mcp' || p.startsWith('/mcp/')) return mcpLimit(c, next);
    return small(c, next);
  });

  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    if (err instanceof ZodError) {
      const msg = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
      return c.json({ error: msg }, 400);
    }
    if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);
    if (err instanceof ConflictError) return c.json({ error: err.message }, 409);
    if (err instanceof MediaError) return c.json({ error: err.message }, err.status);
    const code = (err as { code?: string }).code;
    if (err.name === 'SqliteError' && code?.startsWith('SQLITE_CONSTRAINT')) {
      return c.json({ error: code === 'SQLITE_CONSTRAINT_UNIQUE' ? 'already exists' : 'invalid reference' }, code === 'SQLITE_CONSTRAINT_UNIQUE' ? 409 : 400);
    }
    // Plain Errors from the core are validation messages ("partners must differ", ...).
    if (err.constructor === Error) return c.json({ error: err.message }, 400);
    console.error(`error on ${c.req.method} ${redactPath(c.req.path)}:`, err);
    return c.json({ error: 'internal error' }, 500);
  });

  app.notFound((c) => c.json({ error: 'not found' }, 404));

  app.get('/healthz', (c) => c.json({ status: 'ok', version }));

  // The only unauthenticated /api route: instance flags for the web app, never tree data.
  app.get('/api/public/config', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ landing_enabled: !!opts.landingEnabled, version, repo_url: REPO_URL });
  });

  // ------------------------------------------------------------ auth

  const startSession = (c: Context, userId: string): void => {
    const s = base.createSession(userId);
    setCookie(c, SESSION_COOKIE, s.id, {
      httpOnly: true, sameSite: 'Lax', secure: !!opts.cookieSecure, path: '/', maxAge: SESSION_DAYS * 86400,
    });
  };

  /** Refuses a write whose Origin is another site (SameSite=Lax already blocks most of them). */
  const sameOrigin = (c: Context): void => {
    const origin = c.req.header('origin');
    if (!origin || origin === 'null') return;
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      fail(403, 'bad origin');
    }
    const allowed = new Set([c.req.header('host'), new URL(c.req.url).host]);
    if (opts.publicUrl) allowed.add(new URL(opts.publicUrl).host);
    if (!allowed.has(host)) fail(403, 'cross-origin request refused');
  };

  app.post('/api/auth/login', async (c) => {
    const ip = clientIp(c, trustProxy);
    const wait = limiter.blocked(ip);
    if (wait !== null) {
      c.header('Retry-After', String(wait));
      return c.json({ error: 'too many failed attempts, try again later' }, 429);
    }
    const { email, password } = await jsonBody(c, z.object({ email: z.string().max(320), password: z.string().max(1000) }));
    const user = base.verifyPassword(email, password);
    if (!user) {
      limiter.fail(ip);
      return c.json({ error: 'invalid email or password' }, 401);
    }
    limiter.reset(ip);
    startSession(c, user.id);
    return c.json({ user });
  });

  app.post('/api/auth/logout', (c) => {
    const sid = getCookie(c, SESSION_COOKIE);
    if (sid && SESSION_RE.test(sid)) base.deleteSession(sid);
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: !!opts.cookieSecure });
    return c.json({ ok: true });
  });

  const authenticate: MiddlewareHandler<AppEnv> = async (c, next) => {
    let auth: AuthInfo | null = null;
    const header = c.req.header('authorization');
    if (header) {
      const m = header.match(/^Bearer\s+(\S+)$/i);
      const v = m && TOKEN_RE.test(m[1]!) ? base.verifyToken(m[1]!) : null;
      if (!v) fail(401, 'invalid API token');
      auth = { user: v.user, tokenId: v.token.id, sessionId: null };
    } else {
      const sid = getCookie(c, SESSION_COOKIE);
      const s = sid && SESSION_RE.test(sid) ? base.getSession(sid) : null;
      if (s) {
        auth = { user: s.user, tokenId: null, sessionId: s.session.id };
        // SameSite=Lax already blocks most cross-site writes; also refuse a foreign Origin.
        if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) sameOrigin(c);
      }
    }
    if (!auth) fail(401, 'authentication required');
    c.set('auth', auth);
    c.set('repo', new Repo(db, auth.tokenId ? `token:${auth.tokenId}` : `user:${auth.user.id}`));
    await next();
  };

  app.use('/api/*', async (c, next) => {
    const p = c.req.path;
    if (p === '/api/auth/login' || p === '/api/auth/logout' || p === '/api/public/config' || p.startsWith('/api/public/invites/')) {
      return next();
    }
    return authenticate(c, next);
  });
  app.use('/media/*', authenticate);

  // Roles: viewers read, editors write, owners manage users and tokens (from a browser session).
  app.use('/api/*', async (c, next) => {
    const auth = c.var.auth;
    if (!auth) return next();
    const p = c.req.path;
    if (p.startsWith('/api/tokens') || p.startsWith('/api/users')) {
      if (auth.user.role !== 'owner') fail(403, 'only owners manage users and tokens');
      if (auth.tokenId) fail(403, 'users and tokens are managed from a logged-in session, not with an API token');
    } else if (p.startsWith('/api/invites')) {
      if (auth.user.role !== 'owner') fail(403, 'only owners invite people');
      if (auth.tokenId) fail(403, 'invites are managed from a logged-in session, not with an API token');
    } else if (!['GET', 'HEAD'].includes(c.req.method) && RANK[auth.user.role] < RANK.editor) {
      fail(403, 'viewers cannot change the tree');
    }
    return next();
  });

  app.get('/api/auth/me', (c) => {
    const { user, tokenId } = c.var.auth;
    return c.json({ user, token: tokenId ? base.getToken(tokenId) : null });
  });

  // ------------------------------------------------------------ people

  app.get('/api/stats', (c) => c.json(c.var.repo.stats()));

  app.get('/api/stats/details', (c) => c.json(c.var.repo.statsDetails()));

  app.get('/api/people', (c) => {
    const q = (k: string) => c.req.query(k);
    const sort = q('sort');
    return c.json(
      c.var.repo.listPeople({
        q: q('q'),
        surname: q('surname'),
        place: q('place'),
        born_from: optInt(q('born_from'), 'born_from'),
        born_to: optInt(q('born_to'), 'born_to'),
        living: optBool(q('living'), 'living'),
        sort: sort ? peopleSortSchema.parse(sort) : undefined,
        limit: intParam(q('limit'), 50, 0, 1000),
        offset: intParam(q('offset'), 0, 0, 1e9),
      }),
    );
  });

  app.get('/api/surnames', (c) => c.json({ items: c.var.repo.surnames() }));

  // ------------------------------------------------------------ settings

  app.get('/api/settings', (c) => c.json(c.var.repo.getSettings()));
  app.patch('/api/settings', async (c) => c.json(c.var.repo.updateSettings(await jsonBody(c, settingsPatchSchema))));

  app.post('/api/people', async (c) => c.json(c.var.repo.createPerson(await jsonBody(c, personSchema)), 201));

  app.get('/api/people/:id', (c) => {
    const d = c.var.repo.getDetail(c.req.param('id'));
    if (!d) fail(404, 'person not found');
    return c.json(d);
  });

  app.patch('/api/people/:id', async (c) => c.json(c.var.repo.updatePerson(c.req.param('id'), await jsonBody(c, personSchema))));

  app.delete('/api/people/:id', (c) => {
    c.var.repo.deletePerson(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.post('/api/people/:id/merge/:otherId', (c) => c.json(c.var.repo.mergePeople(c.req.param('id'), c.req.param('otherId'))));

  app.get('/api/people/:id/tree', (c) => {
    const id = c.req.param('id');
    if (!c.var.repo.getPerson(id)) fail(404, 'person not found');
    return c.json(c.var.repo.tree(id, intParam(c.req.query('up'), 4, 0, 12), intParam(c.req.query('down'), 2, 0, 12)));
  });

  app.get('/api/people/:id/duplicates', (c) => c.json({ items: c.var.repo.findDuplicates(c.req.param('id')) }));

  // ------------------------------------------------------------ families & relationships

  app.post('/api/families', async (c) => c.json(c.var.repo.createFamily(await jsonBody(c, familyCreateSchema)), 201));
  app.get('/api/families/:id', (c) => {
    const f = c.var.repo.getFamily(c.req.param('id'));
    if (!f) fail(404, 'family not found');
    return c.json(f);
  });
  app.patch('/api/families/:id', async (c) => c.json(c.var.repo.updateFamily(c.req.param('id'), await jsonBody(c, familyPatchSchema))));
  app.delete('/api/families/:id', (c) => {
    c.var.repo.deleteFamily(c.req.param('id'));
    return c.json({ ok: true });
  });
  app.post('/api/families/:id/children', async (c) => {
    const b = await jsonBody(c, z.object({ child_id: idSchema, relation: childRelationSchema.optional() }));
    return c.json(c.var.repo.addChild(c.req.param('id'), b.child_id, b.relation ?? 'birth'));
  });
  app.delete('/api/families/:id/children/:childId', (c) => c.json(c.var.repo.removeChild(c.req.param('id'), c.req.param('childId'))));

  // type = what relative_id is to person_id ("parent" adds a father or mother of person_id).
  app.post('/api/relationships', async (c) => {
    const b = await jsonBody(
      c,
      z.object({ person_id: idSchema, relative_id: idSchema, type: z.enum(['parent', 'child', 'partner']), relation: childRelationSchema.optional() }),
    );
    return c.json(c.var.repo.addRelationship(b.person_id, b.relative_id, b.type, b.relation ?? 'birth'), 201);
  });
  app.delete('/api/relationships', (c) => {
    const a = c.req.query('person_id');
    const b = c.req.query('relative_id');
    if (!a || !b) fail(400, 'person_id and relative_id are required');
    return c.json({ removed: c.var.repo.removeRelationship(a, b) });
  });

  // b described relative to a: "b is a's …".
  app.get('/api/kinship', (c) => {
    const a = c.req.query('a');
    const b = c.req.query('b');
    if (!a || !b) fail(400, 'a and b are required');
    if (!c.var.repo.getPerson(a) || !c.var.repo.getPerson(b)) fail(404, 'person not found');
    return c.json(relationship(c.var.repo, a, b));
  });

  // ------------------------------------------------------------ events

  app.get('/api/events', (c) => {
    const person_id = c.req.query('person_id');
    const family_id = c.req.query('family_id');
    return c.json({ items: c.var.repo.listEvents({ person_id, family_id }) });
  });
  app.post('/api/events', async (c) => c.json(c.var.repo.createEvent(await jsonBody(c, eventSchema)), 201));
  app.patch('/api/events/:id', async (c) => c.json(c.var.repo.updateEvent(c.req.param('id'), await jsonBody(c, eventSchema))));
  app.delete('/api/events/:id', (c) => {
    c.var.repo.deleteEvent(c.req.param('id'));
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------ media

  app.post('/api/media', async (c) => {
    let form: Record<string, string | File | (string | File)[]>;
    try {
      form = await c.req.parseBody();
    } catch {
      fail(400, 'expected multipart/form-data');
    }
    const file = form.file;
    if (!(file instanceof File)) fail(400, 'missing file field');
    const target = {
      person_id: formString(form.person_id), family_id: formString(form.family_id), event_id: formString(form.event_id),
    };
    const media = await ingestMedia(c.var.repo, mediaDir, new Uint8Array(await file.arrayBuffer()), {
      originalName: file.name || null,
      title: formString(form.title) ?? null,
      description: formString(form.description) ?? null,
      date: formString(form.date) ?? null,
      place: formString(form.place) ?? null,
      target,
      isPrimary: truthy(formString(form.is_primary), false),
      strict: true,
    });
    return c.json(media, 201);
  });

  app.get('/api/media', (c) => {
    const q = { person_id: c.req.query('person_id'), family_id: c.req.query('family_id'), event_id: c.req.query('event_id') };
    return c.json({ items: c.var.repo.listMedia(q) });
  });
  app.get('/api/media/:id', (c) => {
    const m = c.var.repo.getMedia(c.req.param('id'));
    if (!m) fail(404, 'media not found');
    return c.json({ ...m, links: c.var.repo.mediaLinks(m.id) });
  });
  app.patch('/api/media/:id', async (c) => {
    const b = await jsonBody(
      c,
      z.object({
        title: z.string().max(500).nullable().optional(), description: z.string().max(20_000).nullable().optional(),
        date: z.string().max(100).nullable().optional(), place: z.string().max(300).nullable().optional(),
        original_name: z.string().max(300).nullable().optional(),
      }).strict(),
    );
    return c.json(c.var.repo.updateMedia(c.req.param('id'), b));
  });
  app.delete('/api/media/:id', async (c) => {
    const m = c.var.repo.deleteMedia(c.req.param('id'));
    await unlink(join(mediaDir, m.file_name)).catch(() => undefined);
    return c.json({ ok: true });
  });
  const linkSchema = z.object({
    person_id: idSchema.optional(), family_id: idSchema.optional(), event_id: idSchema.optional(), is_primary: z.boolean().optional(),
  }).strict();
  app.post('/api/media/:id/links', async (c) => {
    const { is_primary, ...target } = await jsonBody(c, linkSchema);
    c.var.repo.linkMedia(c.req.param('id'), target, { is_primary });
    return c.json({ links: c.var.repo.mediaLinks(c.req.param('id')) });
  });
  app.delete('/api/media/:id/links', async (c) => {
    // Target in the query or in a JSON body; none removes every link.
    let target: { person_id?: string; family_id?: string; event_id?: string } = {
      person_id: c.req.query('person_id'), family_id: c.req.query('family_id'), event_id: c.req.query('event_id'),
    };
    if (!target.person_id && !target.family_id && !target.event_id && c.req.header('content-type')?.includes('json')) {
      const { is_primary: _ignored, ...t } = await jsonBody(c, linkSchema);
      target = t;
    }
    if (!c.var.repo.getMedia(c.req.param('id'))) fail(404, 'media not found');
    return c.json({ removed: c.var.repo.unlinkMedia(c.req.param('id'), target) });
  });

  app.get('/media/*', (c) => {
    const rel = c.req.path.slice('/media/'.length);
    const m = rel.match(MEDIA_FILE_RE);
    if (!m || !m[2]!.startsWith(m[1]!)) fail(404, 'not found');
    const row = db.prepare('SELECT * FROM media WHERE file_name = ?').get(rel) as Omit<Media, 'url'> | undefined;
    const full = join(mediaDir, rel);
    if (!row || !existsSync(full)) fail(404, 'not found');
    const etag = `"${row.sha256}"`;
    const headers: Record<string, string> = {
      'Content-Type': row.mime,
      'Cache-Control': 'private, max-age=86400',
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
    };
    if (!INLINE_MIME.has(row.mime)) headers['Content-Disposition'] = 'attachment';
    if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers });
    headers['Content-Length'] = String(statSync(full).size);
    return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, { status: 200, headers });
  });

  // ------------------------------------------------------------ sources, citations, tasks

  app.get('/api/sources', (c) => c.json({ items: c.var.repo.listSources() }));
  app.post('/api/sources', async (c) => c.json(c.var.repo.createSource(await jsonBody(c, sourceSchema)), 201));
  app.patch('/api/sources/:id', async (c) => c.json(c.var.repo.updateSource(c.req.param('id'), await jsonBody(c, sourceSchema.partial().strict()))));
  app.get('/api/citations', (c) => {
    const f = { person_id: c.req.query('person_id'), family_id: c.req.query('family_id'), event_id: c.req.query('event_id'), source_id: c.req.query('source_id') };
    return c.json({ items: c.var.repo.listCitations(f) });
  });
  app.post('/api/citations', async (c) => c.json(c.var.repo.createCitation(await jsonBody(c, citationSchema)), 201));
  app.delete('/api/citations/:id', (c) => {
    c.var.repo.deleteCitation(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.get('/api/tasks', (c) => {
    const status = c.req.query('status');
    return c.json({
      items: c.var.repo.listTasksWithPeople({
        person_id: c.req.query('person_id'), status: status ? taskStatusSchema.parse(status) : undefined, q: c.req.query('q'),
      }),
    });
  });
  app.post('/api/tasks', async (c) => c.json(c.var.repo.createTask(await jsonBody(c, taskSchema)), 201));
  app.patch('/api/tasks/:id', async (c) => c.json(c.var.repo.updateTask(c.req.param('id'), await jsonBody(c, taskPatchSchema))));
  app.delete('/api/tasks/:id', (c) => {
    c.var.repo.deleteTask(c.req.param('id'));
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------ import / export

  app.post('/api/import', async (c) => {
    let form: Record<string, string | File | (string | File)[]>;
    try {
      form = await c.req.parseBody();
    } catch {
      fail(400, 'expected multipart/form-data');
    }
    const file = form.file;
    if (!(file instanceof File)) fail(400, 'missing file field');
    const mode = z.enum(['merge', 'replace']).parse(formString(form.mode) ?? 'merge');
    const report = await runImport(c.var.repo, {
      fileName: file.name || 'upload.ged',
      data: new Uint8Array(await file.arrayBuffer()),
      mode,
      downloadRemote: truthy(formString(form.download_remote), true),
      mediaDir,
      download,
    });
    return c.json(report);
  });

  const stamp = () => new Date().toISOString().slice(0, 10);
  app.get('/api/export.ged', (c) => {
    const text = exportGedcom(c.var.repo, { version });
    return c.body(text, 200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="raizes-${stamp()}.ged"`,
      'Cache-Control': 'no-store',
    });
  });
  app.get('/api/export.zip', (c) =>
    new Response(exportZipStream(c.var.repo, mediaDir, version), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="raizes-${stamp()}.zip"`,
        'Cache-Control': 'no-store',
      },
    }));

  app.get('/api/audit', (c) =>
    c.json({
      items: c.var.repo.auditQuery({
        limit: intParam(c.req.query('limit'), 50, 1, 1000),
        offset: intParam(c.req.query('offset'), 0, 0, 1e9),
        entity: c.req.query('entity') || undefined,
        entity_id: c.req.query('entity_id') || undefined,
      }),
    }));
  app.post('/api/audit/:id/undo', (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) fail(400, 'invalid audit id');
    return c.json(c.var.repo.undoAudit(id));
  });

  // ------------------------------------------------------------ tokens & users (owner)

  app.get('/api/tokens', (c) => c.json({ items: c.var.repo.listTokens() }));
  app.post('/api/tokens', async (c) => {
    const { name } = await jsonBody(c, z.object({ name: z.string().trim().min(1).max(100) }));
    const { token, record } = c.var.repo.createToken(c.var.auth.user.id, name);
    return c.json({ ...record, token }, 201);
  });
  app.delete('/api/tokens/:id', (c) => {
    c.var.repo.deleteToken(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.get('/api/users', (c) => c.json({ items: c.var.repo.listUsers() }));
  app.post('/api/users', async (c) => {
    const b = await jsonBody(
      c,
      z.object({ email: z.string().max(320), name: z.string().max(200).nullable().optional(), role: roleSchema, password: z.string().min(8).max(1000).optional() }),
    );
    const password = b.password ?? generatePassword(20);
    const user = c.var.repo.createUser({ email: b.email, name: b.name ?? null, role: b.role, password });
    return c.json(b.password ? { user } : { user, password }, 201);
  });
  app.patch('/api/users/:id', async (c) => {
    const id = c.req.param('id');
    const b = await jsonBody(
      c,
      z.object({ name: z.string().max(200).nullable().optional(), role: roleSchema.optional(), password: z.string().min(8).max(1000).optional() }).strict(),
    );
    if (id === c.var.auth.user.id && b.role && b.role !== 'owner') fail(400, 'you cannot remove your own owner role');
    const { password, ...patch } = b;
    let user = c.var.repo.updateUser(id, patch);
    if (password) {
      c.var.repo.setPassword(id, password);
      user = c.var.repo.getUser(id)!;
    }
    return c.json({ user });
  });
  app.delete('/api/users/:id', (c) => {
    if (c.req.param('id') === c.var.auth.user.id) fail(400, 'you cannot delete yourself');
    c.var.repo.deleteUser(c.req.param('id'));
    return c.json({ ok: true });
  });

  // ------------------------------------------------------------ invites

  app.get('/api/invites', (c) => c.json({ items: c.var.repo.listInvites() }));
  app.post('/api/invites', async (c) => {
    const b = await jsonBody(
      c,
      z.object({
        email: z.string().trim().max(320).nullable().optional(),
        name: z.string().trim().max(200).nullable().optional(),
        role: z.enum(['viewer', 'editor']),
        days: z.number().int().min(1).max(90).optional(),
      }).strict(),
    );
    const { invite, token } = c.var.repo.createInvite({ ...b, createdBy: c.var.auth.user.id });
    c.header('Cache-Control', 'no-store');
    return c.json({ invite, url: `${opts.publicUrl ?? new URL(c.req.url).origin}/convite/${token}` }, 201);
  });
  app.delete('/api/invites/:id', (c) => {
    c.var.repo.revokeInvite(c.req.param('id'));
    return c.json({ ok: true });
  });

  // Public: the invite token is the credential. Bad tokens count against the IP like failed logins.
  const inviteGate = (c: Context): string | Response => {
    const ip = clientIp(c, trustProxy);
    const wait = inviteLimiter.blocked(ip);
    if (wait !== null) {
      c.header('Retry-After', String(wait));
      return c.json({ error: 'too many failed attempts, try again later' }, 429);
    }
    const token = c.req.param('token') ?? '';
    if (!INVITE_TOKEN_RE.test(token) || !base.peekInvite(token)) {
      inviteLimiter.fail(ip);
      c.header('Cache-Control', 'no-store');
      return c.json({ error: 'invite not found, already used or expired' }, 404);
    }
    return token;
  };

  app.get('/api/public/invites/:token', (c) => {
    const token = inviteGate(c);
    if (typeof token !== 'string') return token;
    c.header('Cache-Control', 'no-store');
    return c.json({ ...base.peekInvite(token)!, tree_name: base.getSettings().tree_name });
  });

  app.post('/api/public/invites/:token/accept', async (c) => {
    sameOrigin(c);
    const token = inviteGate(c);
    if (typeof token !== 'string') return token;
    const b = await jsonBody(
      c,
      z.object({
        email: z.string().trim().max(320),
        name: z.string().trim().max(200).nullable().optional(),
        password: z.string().min(INVITE_MIN_PASSWORD).max(1000),
      }),
    );
    const user = base.acceptInvite(token, b);
    startSession(c, user.id);
    return c.json({ user }, 201);
  });

  // ------------------------------------------------------------ MCP

  mountMcp(app, { db, mediaDir, version, publicUrl: opts.publicUrl ?? null, download });

  return app;
}
