// MCP tools over the core Repo. Descriptions are written for the model that calls them.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ConflictError, NotFoundError, type Role, Repo, exportGedcom, relationship } from '../core/index.js';
import { type DownloadOptions, MediaError, downloadUrl, ingestMedia } from '../server/media.js';
import {
  childRelationSchema, citationShape, eventShape, idSchema, peopleSortSchema, personShape, sourceShape, taskStatusSchema,
} from '../server/schemas.js';

export interface ToolContext {
  /** Repo whose audit actor is `token:<id>`. */
  repo: Repo;
  role: Role;
  mediaDir: string;
  /** Base for absolute media links, e.g. https://raizes.example.com. */
  publicUrl: string;
  version: string;
  download?: DownloadOptions;
}

const DATA_NOTE =
  'The tree is Portuguese: names, places and notes are mostly in European Portuguese (pt-PT), e.g. "Maria da Conceição", "Vila Real", "lavrador".';
const DATE_NOTE =
  'Dates are GEDCOM-style text: "12 MAR 1890", "MAR 1890", "1890", "ABT 1890", "BEF 1900", "AFT 1850", "BET 1880 AND 1885".';
const ID_NOTE = 'Person ids come from search_people (or get_person / get_tree results); never invent them.';

class ToolError extends Error {}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

/** Rewrites "/media/…" links in any result to absolute URLs. */
function absolutize<T>(value: T, base: string): T {
  if (Array.isArray(value)) return value.map((v) => absolutize(v, base)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = (k === 'url' || k === 'photo_url') && typeof v === 'string' && v.startsWith('/media/') ? base + v : absolutize(v, base);
    }
    return out as T;
  }
  return value;
}

const RO: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const WRITE: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DESTRUCTIVE: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

export const TOOL_NAMES = [
  'search_people', 'get_person', 'get_tree', 'find_relationship', 'create_person', 'update_person', 'delete_person',
  'add_relationship', 'remove_relationship', 'add_event', 'update_event', 'add_source', 'add_citation', 'add_note_to_bio',
  'attach_media_from_url', 'attach_media_base64', 'list_media', 'find_duplicates', 'merge_people', 'list_research_tasks',
  'add_research_task', 'update_research_task', 'tree_stats', 'recent_changes', 'export_gedcom',
  'get_settings', 'set_home_person', 'list_surnames', 'tree_statistics', 'undo_change',
] as const;

const mediaMeta = {
  person_id: idSchema.optional().describe('Link the file to this person.'),
  family_id: idSchema.optional().describe('Link the file to this family (couple).'),
  event_id: idSchema.optional().describe('Link the file to this event.'),
  is_primary: z.boolean().optional().describe("Make it the person's main photo (needs person_id)."),
  title: z.string().max(500).optional(),
  description: z.string().max(20_000).optional(),
  date: z.string().max(100).optional().describe('Date of the photo or document, GEDCOM-style.'),
  place: z.string().max(300).optional(),
};

export function registerTools(server: McpServer, ctx: ToolContext): void {
  const { repo } = ctx;

  // Wraps a handler: writes need editor, errors become tool errors the model can read.
  const tool = <S extends z.ZodRawShape>(
    name: (typeof TOOL_NAMES)[number],
    description: string,
    shape: S,
    annotations: ToolAnnotations,
    fn: (args: z.infer<z.ZodObject<S>>) => unknown | Promise<unknown>,
  ) => {
    server.registerTool(name, { description, inputSchema: shape, annotations }, (async (args: z.infer<z.ZodObject<S>>) => {
      try {
        if (!annotations.readOnlyHint && ctx.role === 'viewer') throw new ToolError('This API token belongs to a viewer: it can read the tree but not change it.');
        return json(absolutize(await fn(args), ctx.publicUrl));
      } catch (e) {
        const known = e instanceof ToolError || e instanceof NotFoundError || e instanceof ConflictError || e instanceof MediaError
          || (e as Error).constructor === Error;
        if (!known) console.error(`MCP tool ${name} failed:`, e);
        return { isError: true, content: [{ type: 'text', text: known ? (e as Error).message : 'internal error' }] } satisfies CallToolResult;
      }
    }) as never);
  };

  const target = (a: { person_id?: string; family_id?: string; event_id?: string }) => ({
    person_id: a.person_id, family_id: a.family_id, event_id: a.event_id,
  });

  tool(
    'search_people',
    `Find people in the family tree by name, nickname, place, occupation or biography text, optionally narrowed by surname, place, birth years or living status. Accent- and case-insensitive prefix match ("conceicao" finds "Conceição"). Use this first to get person ids for every other tool. Give a query, filters, or both. Returns [{id, display_name, sex, birth_year, death_year, birth_place, is_living, photo_url}]. ${DATA_NOTE}`,
    {
      query: z.string().max(200).optional().describe('Words to search, e.g. "Maria Silva Bragança".'),
      surname: z.string().max(200).optional().describe('Only people with this surname or birth surname (whole word, accents ignored), e.g. "Gonçalves". See list_surnames.'),
      place: z.string().max(300).optional().describe('Only people born or died in a place containing this text, e.g. "Vila Real".'),
      born_from: z.number().int().optional().describe('Born in or after this year.'),
      born_to: z.number().int().optional().describe('Born in or before this year.'),
      living: z.boolean().optional().describe('true: only living people; false: only the deceased.'),
      sort: peopleSortSchema.optional().describe('name (default without query), birth, -birth (newest first) or updated. Without sort a query keeps relevance order.'),
      limit: z.number().int().min(1).max(100).optional().describe('Default 20.'),
      offset: z.number().int().min(0).optional(),
    },
    RO,
    ({ query, limit, offset, ...filters }) => repo.listPeople({ q: query, ...filters, limit: limit ?? 20, offset: offset ?? 0 }).items,
  );

  tool(
    'get_person',
    `Everything known about one person: facts, parents, partners with their children, siblings (half=true for half-siblings), events, media (absolute URLs), source citations and research tasks. ${ID_NOTE}`,
    { person_id: idSchema },
    RO,
    ({ person_id }) => {
      const d = repo.getDetail(person_id);
      if (!d) throw new ToolError(`No person with id ${person_id}. Use search_people to find the right id.`);
      return d;
    },
  );

  tool(
    'get_tree',
    `Ancestors (up) and descendants (down) of a person with their partners, as {root_id, people: PersonSummary[], families: [{id, partner1_id, partner2_id, children: [ids]}]}. Use it to walk generations; use get_person for details of one person. ${ID_NOTE}`,
    {
      person_id: idSchema,
      up: z.number().int().min(0).max(12).optional().describe('Generations of ancestors, default 4.'),
      down: z.number().int().min(0).max(12).optional().describe('Generations of descendants, default 2.'),
    },
    RO,
    ({ person_id, up, down }) => {
      if (!repo.getPerson(person_id)) throw new ToolError(`No person with id ${person_id}.`);
      return repo.tree(person_id, up ?? 4, down ?? 2);
    },
  );

  tool(
    'find_relationship',
    `How person B is related to person A, e.g. B is A's "primo em segundo grau" / "second cousin". Returns {kind: self|blood|spouse|in-law|none, label_pt, label_en, path (ids from A to B), common_ancestors, generations}. The Portuguese label is gendered by B's sex. ${ID_NOTE}`,
    { person_a_id: idSchema, person_b_id: idSchema },
    RO,
    ({ person_a_id, person_b_id }) => {
      for (const id of [person_a_id, person_b_id]) if (!repo.getPerson(id)) throw new ToolError(`No person with id ${id}.`);
      const k = relationship(repo, person_a_id, person_b_id);
      return { ...k, a: repo.summary(person_a_id), b: repo.summary(person_b_id) };
    },
  );

  const personFields = {
    ...personShape,
    sex: personShape.sex.describe('M, F or U (unknown).'),
    given_names: personShape.given_names.describe('First and middle names, e.g. "Maria da Conceição".'),
    surname: personShape.surname.describe('Current surname(s), e.g. "Pereira Gonçalves".'),
    birth_surname: personShape.birth_surname.describe('Surname at birth when it changed with marriage.'),
    birth_date: personShape.birth_date.describe(DATE_NOTE),
    death_date: personShape.death_date.describe(DATE_NOTE),
    birth_place: personShape.birth_place.describe('Place as written, smallest first: "Aldeia, Freguesia, Concelho, Distrito".'),
    is_living: personShape.is_living.describe('true/false, or null when unknown.'),
    bio: personShape.bio.describe('Markdown biography. To add to an existing bio use add_note_to_bio instead.'),
  };

  tool(
    'create_person',
    `Add a new person to the tree. Check search_people first so you do not create a duplicate. Link them to relatives afterwards with add_relationship. ${DATE_NOTE} ${DATA_NOTE}`,
    personFields,
    WRITE,
    (a) => repo.createPerson(a),
  );

  tool(
    'update_person',
    `Change facts of an existing person. Only the fields you pass change; pass null to clear a field. ${DATE_NOTE} ${ID_NOTE}`,
    { person_id: idSchema, ...personFields },
    WRITE,
    ({ person_id, ...patch }) => repo.updatePerson(person_id, patch),
  );

  tool(
    'delete_person',
    `Remove a person from the tree (soft delete: hidden everywhere, kept in the audit log). Only do this when the user clearly asks. ${ID_NOTE}`,
    { person_id: idSchema },
    DESTRUCTIVE,
    ({ person_id }) => {
      repo.deletePerson(person_id);
      return { ok: true, deleted: person_id };
    },
  );

  tool(
    'add_relationship',
    `Link two existing people. type says what relative_id IS to person_id: "parent" (relative is person's father/mother), "child" (relative is person's son/daughter) or "partner" (spouse/partner). Reuses existing families, so adding the second parent joins the first one's family. Returns the family that holds the link. ${ID_NOTE}`,
    {
      person_id: idSchema,
      relative_id: idSchema,
      type: z.enum(['parent', 'child', 'partner']),
      relation: childRelationSchema.optional().describe('For parent/child: birth (default), adopted, step, foster or unknown.'),
    },
    WRITE,
    ({ person_id, relative_id, type, relation }) => repo.addRelationship(person_id, relative_id, type, relation ?? 'birth'),
  );

  tool(
    'remove_relationship',
    `Undo a direct parent/child or partner link between two people, keeping every other link. Returns how many links were removed. ${ID_NOTE}`,
    { person_id: idSchema, relative_id: idSchema },
    DESTRUCTIVE,
    ({ person_id, relative_id }) => ({ removed: repo.removeRelationship(person_id, relative_id) }),
  );

  const eventFields = {
    ...eventShape,
    type: z.string().min(1).max(20).describe('GEDCOM tag: BIRT, DEAT, BAPM, CHR, BURI, MARR, DIV, RESI, OCCU, EDUC, EMIG, IMMI, CENS, MILI, or EVEN with custom_type.'),
    date: eventShape.date.describe(DATE_NOTE),
    person_id: eventShape.person_id.describe('Person the event belongs to (or give family_id for a couple event like MARR).'),
  };

  tool(
    'add_event',
    `Record a life event (baptism, emigration, residence, military service…) for a person or a family. Birth and death dates also live on the person itself (update_person). ${ID_NOTE}`,
    eventFields,
    WRITE,
    (a) => repo.createEvent(a),
  );

  tool(
    'update_event',
    'Change an existing event; event ids come from get_person (events[].id). Only the fields you pass change.',
    { event_id: idSchema, ...eventShape, date: eventShape.date.describe(DATE_NOTE) },
    WRITE,
    ({ event_id, ...patch }) => repo.updateEvent(event_id, patch),
  );

  tool(
    'add_source',
    'Register a source (parish register, civil record, census, book, website) that citations can point to. Returns the source with its id; reuse an existing one when the title already exists.',
    {
      ...sourceShape,
      title: sourceShape.title.describe('e.g. "Registos paroquiais de Aldeia de Cimo, baptismos 1870-1890".'),
      repository: sourceShape.repository.describe('Archive holding it, e.g. "Arquivo Distrital de Vila Real".'),
    },
    WRITE,
    (a) => repo.findSourceByTitle(a.title) ?? repo.createSource(a),
  );

  tool(
    'add_citation',
    'Cite a source as evidence for a person, family or event, with the page/folio and an optional transcription. quality: 0 unreliable, 1 questionable, 2 secondary, 3 primary evidence.',
    citationShape,
    WRITE,
    (a) => repo.createCitation(a),
  );

  tool(
    'add_note_to_bio',
    `Append a markdown paragraph to a person's biography without touching what is there. Write in European Portuguese unless the user asks otherwise. ${ID_NOTE}`,
    { person_id: idSchema, markdown: z.string().min(1).max(50_000) },
    WRITE,
    ({ person_id, markdown }) => repo.appendBio(person_id, markdown),
  );

  tool(
    'attach_media_from_url',
    'Download a photo or document (JPEG, PNG, GIF, WebP, HEIC or PDF, max 50 MB) from a public http(s) URL, store it in the tree and optionally link it to a person, family or event. Identical files are stored once.',
    { url: z.string().url().max(4000), ...mediaMeta },
    { ...WRITE, openWorldHint: true },
    async (a) => {
      const d = await downloadUrl(a.url, ctx.download);
      return ingestMedia(repo, ctx.mediaDir, d.data, {
        originalName: d.name, title: a.title, description: a.description, date: a.date, place: a.place,
        target: target(a), isPrimary: a.is_primary, strict: true,
      });
    },
  );

  tool(
    'attach_media_base64',
    'Store a photo or document given as base64 (JPEG, PNG, GIF, WebP, HEIC or PDF, max 50 MB) and optionally link it to a person, family or event.',
    { data_base64: z.string().min(4).max(72_000_000), file_name: z.string().min(1).max(300).describe('Original file name, e.g. "casamento-1932.jpg".'), ...mediaMeta },
    WRITE,
    async (a) => {
      const data = Buffer.from(a.data_base64.replace(/^data:[^,]*,/, ''), 'base64');
      return ingestMedia(repo, ctx.mediaDir, data, {
        originalName: a.file_name, title: a.title, description: a.description, date: a.date, place: a.place,
        target: target(a), isPrimary: a.is_primary, strict: true,
      });
    },
  );

  tool(
    'list_media',
    'List photos and documents, optionally only those linked to one person, family or event. URLs are absolute and need the same login or API token to open.',
    { person_id: idSchema.optional(), family_id: idSchema.optional(), event_id: idSchema.optional() },
    RO,
    (a) => repo.listMedia(target(a)),
  );

  tool(
    'find_duplicates',
    `People who may be the same as the given one: same normalised name and birth year within 2 (or unknown). Compare them with get_person before merging. ${ID_NOTE}`,
    { person_id: idSchema },
    RO,
    ({ person_id }) => repo.findDuplicates(person_id),
  );

  tool(
    'merge_people',
    'Merge a duplicate into the person to keep: every link (parents, partners, children, events, media, citations) moves to keep_id, empty fields are filled from the duplicate, and the duplicate is removed. Ask the user before merging.',
    { keep_id: idSchema, other_id: idSchema.describe('The duplicate that disappears.') },
    DESTRUCTIVE,
    ({ keep_id, other_id }) => repo.mergePeople(keep_id, other_id),
  );

  tool(
    'list_research_tasks',
    'Open questions and to-dos of the family research ("procurar assento de baptismo", import conflicts named "Conflito: …"), optionally for one person or status.',
    { person_id: idSchema.optional(), status: taskStatusSchema.optional() },
    RO,
    (a) => repo.listTasks(a),
  );

  tool(
    'add_research_task',
    'Note something to research later, optionally about one person. Titles in European Portuguese unless the user asks otherwise.',
    { title: z.string().min(1).max(500), person_id: idSchema.optional(), notes: z.string().max(20_000).optional(), status: taskStatusSchema.optional() },
    WRITE,
    (a) => repo.createTask(a),
  );

  tool(
    'update_research_task',
    'Change a research task: mark it doing/done, rename it or add notes. Task ids come from list_research_tasks.',
    { task_id: idSchema, title: z.string().min(1).max(500).optional(), status: taskStatusSchema.optional(), notes: z.string().max(20_000).nullable().optional() },
    WRITE,
    ({ task_id, ...patch }) => repo.updateTask(task_id, patch),
  );

  tool(
    'tree_stats',
    'Size of the tree: number of people, families, media, sources, living people and the earliest birth year.',
    {},
    RO,
    () => repo.stats(),
  );

  tool(
    'recent_changes',
    'The latest changes to the tree from the audit log (who: user:<id>, token:<id> or import:<file>; what: create/update/delete/merge/import), newest first. Each entry has an id that undo_change takes.',
    { limit: z.number().int().min(1).max(200).optional().describe('Default 20.') },
    RO,
    ({ limit }) => repo.audit(limit ?? 20).map((e) => ({ ...e, before: undefined })),
  );

  tool(
    'get_settings',
    'Instance settings: home_person_id (the person the family tree is centred on, usually the owner; use it as "me" for find_relationship) and tree_name.',
    {},
    RO,
    () => {
      const s = repo.getSettings();
      return { ...s, home_person: s.home_person_id ? repo.summary(s.home_person_id) : null };
    },
  );

  tool(
    'set_home_person',
    `Set the home person the tree opens on (pass null to clear). Only when the user asks. ${ID_NOTE}`,
    { person_id: idSchema.nullable() },
    WRITE,
    ({ person_id }) => repo.updateSettings({ home_person_id: person_id }),
  );

  tool(
    'list_surnames',
    `Every surname in the tree with how many people carry it (surname or birth surname, accents ignored), most common first. Use a surname with search_people's surname filter. ${DATA_NOTE}`,
    { limit: z.number().int().min(1).max(1000).optional().describe('Default 100.') },
    RO,
    ({ limit }) => repo.surnames().slice(0, limit ?? 100),
  );

  tool(
    'tree_statistics',
    'Detailed statistics: births and deaths per decade, top 15 surnames and places, average lifespan in years, the 5 oldest ancestors, the 5 longest-lived people with their age, the longest generation chain, and counts of open research tasks and open import conflicts. For plain counts use tree_stats.',
    {},
    RO,
    () => repo.statsDetails(),
  );

  tool(
    'undo_change',
    'Revert one change listed by recent_changes, by its audit id: a creation is removed, an update is rolled back to the previous values, a deletion is restored. Refused when the same record changed again later (undo the newer change first) and for merges and imports. The revert itself is logged. Confirm with the user first.',
    { audit_id: z.number().int().min(1).describe('The id of the entry in recent_changes.') },
    DESTRUCTIVE,
    ({ audit_id }) => repo.undoAudit(audit_id),
  );

  tool(
    'export_gedcom',
    'The whole tree as GEDCOM 5.5.1 text (can be large). Prefer search_people / get_tree for questions; use this only when the user wants the file.',
    {},
    RO,
    () => ({ gedcom: exportGedcom(repo, { version: ctx.version }) }),
  );
}
