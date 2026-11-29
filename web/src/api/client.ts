// Typed wrapper over the REST API in docs/spec.md. Every call sends the session cookie;
// a 401 anywhere except the login call sends the browser to /login.
import type {
  ApiToken,
  AppSettings,
  AuditEntry,
  AuditQuery,
  Citation,
  CitationInput,
  CreatedInvite,
  CreatedToken,
  EventInput,
  EventRec,
  Family,
  FamilyInput,
  ImportReport,
  Invite,
  InviteAccept,
  InviteInput,
  InvitePreview,
  Kinship,
  Media,
  MediaPatch,
  Person,
  PersonDetail,
  PersonInput,
  PersonList,
  PeopleFilters,
  PersonSummary,
  PublicConfig,
  RelationshipType,
  ResearchTask,
  Source,
  SourceInput,
  Stats,
  StatsDetails,
  SurnameCount,
  TaskInput,
  TaskWithPerson,
  TreeData,
  UndoResult,
  User,
} from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

/** Builds `/api/...?a=1` and drops empty query values. */
export function buildUrl(path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

let unauthorizedHandler: () => void = () => {
  if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
    const next = window.location.pathname + window.location.search;
    window.location.assign(`/login?next=${encodeURIComponent(next)}`);
  }
};

/** Tests and the app shell can replace what happens on a 401. */
export function setUnauthorizedHandler(fn: () => void): void {
  unauthorizedHandler = fn;
}

interface RequestOpts {
  query?: Query;
  body?: unknown;
  form?: FormData;
  /** Do not redirect on 401 (login form, session probe). */
  allow401?: boolean;
}

async function request<T>(method: string, path: string, opts: RequestOpts = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(buildUrl(path, opts.query), {
    method,
    headers,
    body,
    credentials: 'include',
  });
  if (res.status === 401 && !opts.allow401) unauthorizedHandler();
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const serverMsg =
      data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : '';
    const msg = serverMsg || `${res.status} ${res.statusText}`;
    throw new ApiError(res.status, msg, data);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  // auth
  login: (email: string, password: string) =>
    request<User | { user: User }>('POST', '/api/auth/login', { body: { email, password }, allow401: true }),
  logout: () => request<void>('POST', '/api/auth/logout'),
  me: () => request<User | { user: User }>('GET', '/api/auth/me', { allow401: true }).then(unwrapUser),

  stats: () => request<Stats>('GET', '/api/stats'),

  // people
  listPeople: (q?: string, limit = 20, offset = 0) =>
    request<PersonList>('GET', '/api/people', { query: { q, limit, offset } }),
  createPerson: (input: PersonInput) => request<Person>('POST', '/api/people', { body: input }),
  getPerson: (id: string) => request<PersonDetail>('GET', `/api/people/${enc(id)}`),
  updatePerson: (id: string, input: PersonInput) => request<Person>('PATCH', `/api/people/${enc(id)}`, { body: input }),
  deletePerson: (id: string) => request<void>('DELETE', `/api/people/${enc(id)}`),
  mergePeople: (id: string, otherId: string) =>
    request<Person>('POST', `/api/people/${enc(id)}/merge/${enc(otherId)}`),
  tree: (id: string, up = 4, down = 2) => request<TreeData>('GET', `/api/people/${enc(id)}/tree`, { query: { up, down } }),
  duplicates: (id: string) => request<PersonSummary[]>('GET', `/api/people/${enc(id)}/duplicates`),

  // families
  createFamily: (input: FamilyInput) => request<Family>('POST', '/api/families', { body: input }),
  updateFamily: (id: string, input: Partial<FamilyInput> & Partial<Family>) =>
    request<Family>('PATCH', `/api/families/${enc(id)}`, { body: input }),
  deleteFamily: (id: string) => request<void>('DELETE', `/api/families/${enc(id)}`),
  addChild: (familyId: string, childId: string, relation = 'birth') =>
    request<Family>('POST', `/api/families/${enc(familyId)}/children`, { body: { child_id: childId, relation } }),
  removeChild: (familyId: string, childId: string) =>
    request<void>('DELETE', `/api/families/${enc(familyId)}/children/${enc(childId)}`),
  /** `type` is what relative_id is to person_id: 'parent' means relative is a parent of person. */
  addRelationship: (personId: string, relativeId: string, type: RelationshipType) =>
    request<Family>('POST', '/api/relationships', { body: { person_id: personId, relative_id: relativeId, type } }),

  kinship: (a: string, b: string) => request<Kinship>('GET', '/api/kinship', { query: { a, b } }),

  // events
  createEvent: (input: EventInput) => request<EventRec>('POST', '/api/events', { body: input }),
  updateEvent: (id: string, input: Partial<EventInput>) => request<EventRec>('PATCH', `/api/events/${enc(id)}`, { body: input }),
  deleteEvent: (id: string) => request<void>('DELETE', `/api/events/${enc(id)}`),

  // media
  uploadMedia: (file: File, opts: { title?: string; description?: string; person_id?: string; is_primary?: boolean } = {}) => {
    const form = new FormData();
    form.set('file', file);
    if (opts.title) form.set('title', opts.title);
    if (opts.description) form.set('description', opts.description);
    if (opts.person_id) form.set('person_id', opts.person_id);
    if (opts.is_primary) form.set('is_primary', 'true');
    return request<Media>('POST', '/api/media', { form });
  },
  listMedia: (personId?: string) =>
    request<Media[] | { items: Media[] }>('GET', '/api/media', { query: { person_id: personId } }).then((r) =>
      Array.isArray(r) ? r : r.items,
    ),
  updateMedia: (id: string, patch: MediaPatch) => request<Media>('PATCH', `/api/media/${enc(id)}`, { body: patch }),
  deleteMedia: (id: string) => request<void>('DELETE', `/api/media/${enc(id)}`),
  linkMedia: (
    id: string,
    link: { person_id?: string; family_id?: string; event_id?: string; is_primary?: boolean },
  ) => request<void>('POST', `/api/media/${enc(id)}/links`, { body: link }),
  unlinkMedia: (id: string, link: { person_id?: string; family_id?: string; event_id?: string }) =>
    request<void>('DELETE', `/api/media/${enc(id)}/links`, { body: link }),

  // sources and citations
  listSources: () => request<Source[]>('GET', '/api/sources'),
  createSource: (input: SourceInput) => request<Source>('POST', '/api/sources', { body: input }),
  createCitation: (input: CitationInput) => request<Citation>('POST', '/api/citations', { body: input }),
  deleteCitation: (id: string) => request<void>('DELETE', `/api/citations/${enc(id)}`),

  // research tasks
  listTasks: (query?: { person_id?: string; status?: string }) =>
    request<ResearchTask[]>('GET', '/api/tasks', { query }),
  createTask: (input: TaskInput) => request<ResearchTask>('POST', '/api/tasks', { body: input }),
  updateTask: (id: string, input: TaskInput) => request<ResearchTask>('PATCH', `/api/tasks/${enc(id)}`, { body: input }),

  // import / export
  importFile: (file: File, mode: 'merge' | 'replace') => {
    const form = new FormData();
    form.set('file', file);
    form.set('mode', mode);
    return request<ImportReport>('POST', '/api/import', { form });
  },
  exportGedUrl: '/api/export.ged',
  exportZipUrl: '/api/export.zip',

  audit: (limit = 20) => request<AuditEntry[] | { items: AuditEntry[] }>('GET', '/api/audit', { query: { limit } }).then((r) =>
    Array.isArray(r) ? r : r.items,
  ),

  // tokens and users
  listTokens: () => request<ApiToken[]>('GET', '/api/tokens'),
  createToken: (name: string) => request<CreatedToken>('POST', '/api/tokens', { body: { name } }),
  revokeToken: (id: string) => request<void>('DELETE', `/api/tokens/${enc(id)}`),
  /** Not in the spec's endpoint list yet; the settings page hides the section when it fails. */
  listUsers: () => request<User[] | { items: User[] }>('GET', '/api/users').then((r) => (Array.isArray(r) ? r : r.items)),

  // invites: owner manages them; the invitee uses the public calls without a session
  listInvites: () => request<{ items: Invite[] }>('GET', '/api/invites').then(unwrapItems),
  createInvite: (input: InviteInput) => request<CreatedInvite>('POST', '/api/invites', { body: input }),
  revokeInvite: (id: string) => request<void>('DELETE', `/api/invites/${enc(id)}`),
  peekInvite: (token: string) => request<InvitePreview>('GET', `/api/public/invites/${enc(token)}`, { allow401: true }),
  acceptInvite: (token: string, input: InviteAccept) =>
    request<{ user: User }>('POST', `/api/public/invites/${enc(token)}/accept`, { body: input, allow401: true }).then((r) => r.user),

  /** Public, no login: never triggers the 401 redirect. */
  getPublicConfig: () => request<PublicConfig>('GET', '/api/public/config', { allow401: true }),
  // v0.2: editing, tasks and history. These unwrap `{items}` lists.
  fetchDuplicates: (id: string) =>
    request<PersonSummary[] | { items: PersonSummary[] }>('GET', `/api/people/${enc(id)}/duplicates`).then(unwrapItems),
  /** Removes whatever parent, child or partner link joins the two people. */
  removeRelationship: (personId: string, relativeId: string) =>
    request<{ removed: number }>('DELETE', '/api/relationships', { query: { person_id: personId, relative_id: relativeId } }),
  fetchSources: () => request<Source[] | { items: Source[] }>('GET', '/api/sources').then(unwrapItems),
  setPrimaryMedia: (personId: string, mediaId: string | null) =>
    request<Person>('PATCH', `/api/people/${enc(personId)}`, { body: { primary_media_id: mediaId } }),
  getSettings: () => request<AppSettings>('GET', '/api/settings'),
  updateSettings: (patch: Partial<AppSettings>) => request<AppSettings>('PATCH', '/api/settings', { body: patch }),
  fetchTasks: (query: { status?: string; person_id?: string; q?: string } = {}) =>
    request<TaskWithPerson[] | { items: TaskWithPerson[] }>('GET', '/api/tasks', { query }).then(unwrapItems),
  deleteTask: (id: string) => request<void>('DELETE', `/api/tasks/${enc(id)}`),
  fetchAudit: (query: AuditQuery = {}) =>
    request<AuditEntry[] | { items: AuditEntry[] }>('GET', '/api/audit', { query: { ...query } }).then(unwrapItems),
  undoAudit: (id: number) => request<UndoResult>('POST', `/api/audit/${id}/undo`),

  // v0.2 browsing
  /** `GET /api/people` with the list filters; `living` is sent as "true"/"false". */
  searchPeople: (f: PeopleFilters = {}) => request<PersonList>('GET', '/api/people', { query: { ...f } }),
  surnames: () =>
    request<SurnameCount[] | { items: SurnameCount[] }>('GET', '/api/surnames').then(unwrapItems),
  statsDetails: () => request<StatsDetails>('GET', '/api/stats/details'),

  // v0.3 visual pages: the timeline reads every event and the families they belong to.
  listEvents: (query: { person_id?: string; family_id?: string } = {}) =>
    request<EventRec[] | { items: EventRec[] }>('GET', '/api/events', { query }).then(unwrapItems),
  getFamily: (id: string) => request<Family>('GET', `/api/families/${enc(id)}`),
  /** Every person matching `f`, fetched 1000 at a time (the API's page limit), up to `cap`. */
  allPeople: async (f: PeopleFilters = {}, cap = 20000) => {
    const items: PersonSummary[] = [];
    for (let offset = 0; offset < cap; offset += 1000) {
      const page = await request<PersonList>('GET', '/api/people', { query: { ...f, limit: 1000, offset } });
      items.push(...page.items);
      if (page.items.length < 1000 || items.length >= page.total) break;
    }
    return items;
  },

  health: () => request<{ status: string; version: string }>('GET', '/healthz'),
};

function unwrapItems<T>(r: T[] | { items: T[] }): T[] {
  return Array.isArray(r) ? r : (r?.items ?? []);
}

function unwrapUser(r: User | { user: User }): User {
  return 'user' in r ? r.user : r;
}

export type Api = typeof api;
