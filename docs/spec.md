# Raízes — design spec

Raízes is a self-hosted, open-source (AGPL-3.0) family-tree app. One instance holds one
family's tree. It imports GEDCOM from MyHeritage, FamilySearch, Ancestry and others, stores
photos and documents, calculates kinship between any two people, and exposes the whole tree
to AI assistants through an MCP server.

**The code is public. The data never is.** No tree data, photo, `.ged` file or database is
ever committed. Every page and API route requires a login, except `/healthz`, `/login`, `/api/public/config`
(instance flags only, never tree data) and the invite pages `/convite/:token` and
`/api/public/invites/:token` (only the invite's own name, email, role, inviter and tree name).

## Layout

```
src/core/     pure domain + SQLite persistence. No HTTP. Vitest unit tests.
  db.ts         open(path) -> Db; runs SQL migrations in src/core/migrations/*.sql in order
  repo.ts       CRUD for every entity below, all writes recorded in audit_log
  gedcom.ts     parseGedcom(text) -> GedcomDoc; importGedcom(db, text, opts); exportGedcom(db) -> string
  kinship.ts    relationship(db, aId, bId) -> Kinship (path + Portuguese and English label)
  search.ts     full-text search (SQLite FTS5) over names, places, bio, notes
  dates.ts      GEDCOM date parsing -> sortable int + display string
  types.ts      the shared types (the contract — see below)
src/server/   Hono HTTP server. Auth, REST API, media files, MCP endpoint, serves web/dist.
src/mcp/      MCP server (tools below). Mounted at POST /mcp (Streamable HTTP) and as a stdio bin.
web/          React + Vite + TypeScript SPA. Built to web/dist and served by the server.
```

Runtime: Node 22, TypeScript (ESM), `better-sqlite3`, `hono` + `@hono/node-server`,
`@modelcontextprotocol/sdk`, `zod`, `vitest`. Web: React 18, Vite, `react-router-dom`,
`family-chart` (MIT) for the tree view. No other heavy dependencies without reason.

Data lives in `DATA_DIR` (default `./data`): `raizes.db` and `media/<sha256-prefix>/<sha256>.<ext>`.

## Data model (SQLite)

All ids are text UUIDv7-ish strings (`crypto.randomUUID()` is fine). Timestamps are ISO strings.
Dates are kept as the original GEDCOM-style text (`"12 MAR 1890"`, `"ABT 1890"`, `"BET 1880 AND 1885"`)
plus an integer `*_sort` (YYYYMMDD, unknown parts = 00, null if unparseable) for ordering.

| table | columns |
|---|---|
| `person` | id, given_names, surname, birth_surname (maiden name), nickname, sex (`M`/`F`/`U`), birth_date, birth_date_sort, birth_place, death_date, death_date_sort, death_place, is_living (0/1/null=unknown), occupation, bio (markdown), external_ids (JSON: `{"myheritage":"…","familysearch":"…","ancestry":"…","gedcom_xref":"@I1@"}`), primary_media_id, created_at, updated_at, deleted_at |
| `family` | id, partner1_id, partner2_id, kind (`married`/`partners`/`unknown`), marriage_date, marriage_date_sort, marriage_place, divorce_date, notes, external_ids, created_at, updated_at, deleted_at |
| `family_child` | family_id, child_id, relation (`birth`/`adopted`/`step`/`foster`/`unknown`), sort_order — PK (family_id, child_id) |
| `event` | id, person_id?, family_id?, type (GEDCOM tag: BIRT, DEAT, BAPM, CHR, BURI, MARR, DIV, RESI, OCCU, EDUC, EMIG, IMMI, CENS, MILI, EVEN…), custom_type, date, date_sort, place, description, notes, created_at, updated_at |
| `media` | id, sha256 (unique), file_name (stored relative path), original_name, mime, size, title, description, date, date_sort, place, created_at |
| `media_link` | media_id, person_id?, family_id?, event_id?, is_primary, crop (JSON face box, optional) |
| `source` | id, title, author, publication, repository, url, notes, created_at |
| `citation` | id, source_id, person_id?, family_id?, event_id?, page, quality (0-3), text, created_at |
| `research_task` | id, person_id?, title, status (`open`/`doing`/`done`), notes, created_at, updated_at |
| `app_user` | id, email (unique), name, password_hash (scrypt), role (`owner`/`editor`/`viewer`), created_at |
| `session` | id (random 32 bytes hex), user_id, expires_at |
| `api_token` | id, user_id, name, token_hash (sha256), created_at, last_used_at |
| `invite` | id, token_hash (sha256 of the link token, unique), email?, name?, role (`editor`/`viewer`, never `owner`), created_by, created_at, expires_at, used_at, used_by |
| `app_setting` | key (PK), value — `home_person_id`, `tree_name` |
| `audit_log` | id, at, actor (`user:<id>` / `token:<id>` / `import:<file>`), action (`create`/`update`/`delete`/`merge`/`import`), entity, entity_id, before (JSON), after (JSON) |

`person_fts` is an FTS5 table over given_names, surname, birth_surname, nickname, birth_place,
death_place, occupation, bio — kept in sync by triggers.

Deletes are soft (`deleted_at`) for person and family; an import or merge never hard-deletes.

## Kinship

`relationship(db, a, b)` finds the lowest common ancestor(s) via BFS over parent links
(`family_child` → `family` partners), plus spouse links, and returns:

```ts
{ kind: 'self'|'blood'|'spouse'|'in-law'|'none',
  path: string[],            // person ids from a to b
  common_ancestors: string[],
  generations: [number, number], // steps from a and from b up to the common ancestor
  label_pt: string,          // e.g. "primo direito", "tio-avô", "bisavó", "sobrinha", "cunhado", "primo em segundo grau, uma vez removido"
  label_en: string }
```

Portuguese labels must be gendered by the sex of b (pai/mãe, avô/avó, tio/tia, primo/prima,
irmão/irmã, sobrinho/sobrinha, neto/neta, bisavô/bisavó, trisavô/trisavó, tetravô/tetravó,
then "5.º avô" etc.). Cousins: `(min(g)-1)` → "primo direito" (1), "primo em segundo grau" (2),
"primo em terceiro grau" (3); `|g0-g1|` → ", uma vez removido" / ", duas vezes removido".
Half-siblings ("meio-irmão") when only one parent is shared. In-laws: spouse's blood relative
or blood relative's spouse ("sogro", "genro", "nora", "cunhado", "cunhada"); anything else → "parente por afinidade".

## GEDCOM

- Parse GEDCOM 5.5 / 5.5.1 / 7.0 lines (`level [xref] TAG [value]`), CONC/CONT joining,
  UTF-8 with or without BOM, ANSEL not required (warn).
- Import INDI (NAME with GIVN/SURN/_MARNM/_MARRNM, SEX, BIRT, DEAT, BAPM/CHR, BURI, OCCU, RESI,
  EVEN, NOTE, OBJE, SOUR, `_UID`, `RIN`, `RFN`, `_FSFTID` FamilySearch id, `_MHID`/MyHeritage ids,
  `_PHOTO` / `_PRIM` primary photo), FAM (HUSB, WIFE, CHIL with `_FREL`/`_MREL`/PEDI, MARR, DIV),
  SOUR, OBJE (FILE, FORM, TITL), NOTE records.
- Media: `OBJE.FILE` may be a URL (MyHeritage exports `https://…mhcache.com/…`), an absolute or
  relative path. Import takes an optional `mediaResolver(fileRef) -> Buffer | null`; the server
  passes one that reads from an uploaded ZIP and optionally downloads http(s) URLs.
- **Merge mode:** when importing into a non-empty tree, match people by external id first, then
  by (normalised name + birth year ± 2 + a matching parent or spouse). Matches are updated (only
  empty fields filled; conflicts go to `research_task` as "Conflito: …"), others created.
  The import returns a report `{created, updated, conflicts, media_imported, media_missing, warnings}`.
- Export produces valid GEDCOM 5.5.1 UTF-8 with OBJE FILE paths relative to `media/`, so
  `export.zip` = `tree.ged` + `media/`.

## REST API (all JSON, all under `/api`, all need a session cookie or `Authorization: Bearer <token>`)

```
POST   /api/auth/login {email,password}        -> sets cookie `raizes_session`
POST   /api/auth/logout
GET    /api/auth/me
GET    /api/stats                              -> {people, families, media, sources, living, earliest_year}
GET    /api/stats/details                      -> {by_decade, top_surnames, top_places, avg_lifespan, oldest_ancestors, longest_lived, max_generations, tasks_open, conflicts_open}
GET    /api/people?q=&surname=&place=&born_from=&born_to=&living=&sort=name|birth|-birth|updated&limit=&offset=
                                               -> {items: PersonSummary[], total}
GET    /api/surnames                           -> {items: {surname, count}[]}
GET    /api/settings   PATCH /api/settings     -> {home_person_id, tree_name}
POST   /api/people                             -> Person
GET    /api/people/:id                         -> PersonDetail (person + parents + partners/families + children + siblings + events + media + citations + tasks)
PATCH  /api/people/:id
DELETE /api/people/:id                         (soft)
POST   /api/people/:id/merge/:otherId          -> keeps :id, moves links from otherId
GET    /api/people/:id/tree?up=4&down=2        -> {nodes, families} for the chart
GET    /api/people/:id/duplicates              -> candidates
POST   /api/families                           {partner1_id?, partner2_id?, kind, children?: [{child_id, relation}]}
PATCH  /api/families/:id   DELETE /api/families/:id
POST   /api/families/:id/children {child_id, relation}   DELETE /api/families/:id/children/:childId
POST   /api/relationships {person_id, relative_id, type: 'parent'|'child'|'partner'}  -> convenience; creates/reuses families
GET    /api/kinship?a=&b=                      -> Kinship
POST   /api/events  PATCH /api/events/:id  DELETE /api/events/:id
POST   /api/media (multipart: file, title?, description?, person_id?, is_primary?)  -> Media
GET    /api/media?person_id=    PATCH /api/media/:id   DELETE /api/media/:id
POST   /api/media/:id/links {person_id|family_id|event_id, is_primary?}   DELETE /api/media/:id/links
GET    /media/:file                            -> the file (auth required, Cache-Control private)
POST   /api/sources  GET /api/sources  POST /api/citations  DELETE /api/citations/:id
GET    /api/tasks?status=&person_id=&q=        -> {items: (ResearchTask & {person})[]}
POST   /api/tasks  PATCH /api/tasks/:id  DELETE /api/tasks/:id
POST   /api/import (multipart: file = .ged or .zip, mode = merge|replace)  -> ImportReport
GET    /api/export.ged   GET /api/export.zip
GET    /api/audit?limit=&offset=&entity=&entity_id=
POST   /api/audit/:id/undo                     -> {ok, entity, entity_id}; 409 if the entity changed since, 400 for merge/import
GET    /api/tokens  POST /api/tokens {name} -> {token (shown once)}  DELETE /api/tokens/:id
GET    /api/invites                            -> {items: Invite[]}  (owner, from a session; no token hashes)
POST   /api/invites {name?, email?, role: viewer|editor, days? (1-90, default 14)}  -> {invite, url}  (url shown once)
DELETE /api/invites/:id                        (owner) revokes
GET    /api/public/invites/:token              -> {name, email, role, invited_by, tree_name}; 404 if unknown, used or expired (no auth)
POST   /api/public/invites/:token/accept {email, name?, password (>= 10)}  -> {user}; sets `raizes_session` (no auth)
GET    /healthz                                -> {"status":"ok","version":"…"}  (no auth)
GET    /api/public/config                      -> {landing_enabled, version, repo_url}  (no auth, no tree data)
```

Roles: `viewer` reads, `editor` writes, `owner` also manages users, tokens and invites.

Invites: the owner creates a one-time link `${PUBLIC_URL or request origin}/convite/<token>` and
sends it however they like; nothing is emailed. The token is 32 random bytes (base64url); only its
sha256 is stored, and neither appears in `audit_log` or request logs. Accepting creates the user with
the invite's role and marks the invite used in one transaction, so a link works once. Failed
lookups (unknown, used, expired or malformed tokens) count against the client IP like failed logins
(10 per 15 minutes, a separate budget from login). The account's audit rows use `actor = invite:<id>`.

## MCP server

Mounted at `POST /mcp` (Streamable HTTP, stateless, `Authorization: Bearer <api token>`),
and runnable locally as `npx raizes-mcp --url https://… --token …` (stdio → proxies to the HTTP API).

Tools (zod-validated input, JSON text output):
`search_people`, `get_person`, `get_tree` (ancestors/descendants), `find_relationship`,
`create_person`, `update_person`, `delete_person`, `add_relationship`, `remove_relationship`,
`add_event`, `update_event`, `add_source`, `add_citation`, `add_note_to_bio` (append markdown),
`attach_media_from_url`, `attach_media_base64`, `list_media`, `find_duplicates`, `merge_people`,
`list_research_tasks`, `add_research_task`, `update_research_task`, `tree_stats`,
`recent_changes`, `export_gedcom`, `get_settings`, `set_home_person`, `list_surnames`,
`tree_statistics`, `undo_change`.

Every write the MCP makes is in `audit_log` with `actor = token:<id>`.

## Web UI

Portuguese (pt-PT) first, English second (simple i18n dictionary). Pages: login; home
(stats, recent changes, search); tree view (family-chart, click to re-centre, ancestors/descendants
toggle); person page (photo, facts, timeline of events, bio rendered from markdown, family links,
gallery, sources, research tasks, edit form, kinship-to-me); gallery; import/export; settings
(API tokens with copy-once, users, family invites); the public invite page `/convite/:token`. Responsive down to 375 px. Living people's details are shown
to logged-in users only — there is no public view.
