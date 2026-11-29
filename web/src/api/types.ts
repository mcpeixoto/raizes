// Mirror of src/core/types.ts (the JSON contract). The web package must not import outside web/,
// so keep this file in step with that one by hand.

export type Sex = 'M' | 'F' | 'U';
export type FamilyKind = 'married' | 'partners' | 'unknown';
export type ChildRelation = 'birth' | 'adopted' | 'step' | 'foster' | 'unknown';
export type Role = 'owner' | 'editor' | 'viewer';
export type TaskStatus = 'open' | 'doing' | 'done';

export interface ExternalIds {
  myheritage?: string;
  familysearch?: string;
  ancestry?: string;
  gedcom_xref?: string;
  [k: string]: string | undefined;
}

export interface Person {
  id: string;
  given_names: string | null;
  surname: string | null;
  birth_surname: string | null;
  nickname: string | null;
  sex: Sex;
  birth_date: string | null;
  birth_date_sort: number | null;
  birth_place: string | null;
  death_date: string | null;
  death_date_sort: number | null;
  death_place: string | null;
  is_living: boolean | null;
  occupation: string | null;
  bio: string | null;
  external_ids: ExternalIds;
  primary_media_id: string | null;
  created_at: string;
  updated_at: string;
}

export type PersonInput = Partial<Omit<Person, 'id' | 'created_at' | 'updated_at' | 'birth_date_sort' | 'death_date_sort'>>;

export interface PersonSummary {
  id: string;
  display_name: string; // "Given Surname"
  sex: Sex;
  birth_year: number | null;
  death_year: number | null;
  birth_place: string | null;
  is_living: boolean | null;
  photo_url: string | null; // "/media/<file>" of primary media
}

export interface Family {
  id: string;
  partner1_id: string | null;
  partner2_id: string | null;
  kind: FamilyKind;
  marriage_date: string | null;
  marriage_date_sort: number | null;
  marriage_place: string | null;
  divorce_date: string | null;
  notes: string | null;
  external_ids: ExternalIds;
  children: { child_id: string; relation: ChildRelation; sort_order: number }[];
  created_at: string;
  updated_at: string;
}

export interface EventRec {
  id: string;
  person_id: string | null;
  family_id: string | null;
  type: string; // GEDCOM tag
  custom_type: string | null;
  date: string | null;
  date_sort: number | null;
  place: string | null;
  description: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Media {
  id: string;
  sha256: string;
  file_name: string; // relative to DATA_DIR/media
  original_name: string | null;
  mime: string;
  size: number;
  title: string | null;
  description: string | null;
  date: string | null;
  date_sort: number | null;
  place: string | null;
  url: string; // "/media/<file_name>"
  created_at: string;
}

export interface Source {
  id: string;
  title: string;
  author: string | null;
  publication: string | null;
  repository: string | null;
  url: string | null;
  notes: string | null;
  created_at: string;
}

export interface Citation {
  id: string;
  source_id: string;
  person_id: string | null;
  family_id: string | null;
  event_id: string | null;
  page: string | null;
  quality: number | null;
  text: string | null;
  created_at: string;
}

export interface ResearchTask {
  id: string;
  person_id: string | null;
  title: string;
  status: TaskStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PersonDetail {
  person: Person;
  parents: PersonSummary[];
  families: { family: Family; partner: PersonSummary | null; children: PersonSummary[] }[];
  siblings: (PersonSummary & { half: boolean })[];
  events: EventRec[];
  media: Media[];
  citations: (Citation & { source: Source })[];
  tasks: ResearchTask[];
}

export interface TreeData {
  root_id: string;
  people: PersonSummary[];
  families: { id: string; partner1_id: string | null; partner2_id: string | null; children: string[] }[];
}

export interface Kinship {
  kind: 'self' | 'blood' | 'spouse' | 'in-law' | 'none';
  path: string[];
  common_ancestors: string[];
  generations: [number, number] | null;
  label_pt: string;
  label_en: string;
}

export interface ImportReport {
  created: number;
  updated: number;
  families_created: number;
  conflicts: number;
  media_imported: number;
  media_missing: number;
  warnings: string[];
}

export interface Stats {
  people: number;
  families: number;
  media: number;
  sources: number;
  living: number;
  earliest_year: number | null;
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  action: 'create' | 'update' | 'delete' | 'merge' | 'import';
  entity: string;
  entity_id: string | null;
  before: unknown;
  after: unknown;
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  created_at: string;
}

// Shapes the REST API returns that src/core/types.ts does not name.

export interface PersonList {
  items: PersonSummary[];
  total: number;
}

export interface ApiToken {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export interface CreatedToken {
  id?: string;
  name?: string;
  token: string; // plain text, returned once
}

export type RelationshipType = 'parent' | 'child' | 'partner';

export interface FamilyInput {
  partner1_id?: string | null;
  partner2_id?: string | null;
  kind: FamilyKind;
  children?: { child_id: string; relation: ChildRelation }[];
}

export type EventInput = Partial<Omit<EventRec, 'id' | 'created_at' | 'updated_at' | 'date_sort'>> & { type: string };

export type TaskInput = Partial<Pick<ResearchTask, 'person_id' | 'title' | 'status' | 'notes'>>;

export type SourceInput = Partial<Omit<Source, 'id' | 'created_at'>> & { title: string };

export type CitationInput = Partial<Omit<Citation, 'id' | 'created_at'>> & { source_id: string };

export type MediaPatch = Partial<Pick<Media, 'title' | 'description' | 'date' | 'place'>>;

/** `GET /api/public/config`: needs no login and never carries tree data. */
export interface PublicConfig {
  landing_enabled: boolean;
  version: string;
  repo_url: string;
}
// v0.2 additions (settings, task list, undo).

export interface AppSettings {
  home_person_id: string | null;
  tree_name: string | null;
}

export type TaskWithPerson = ResearchTask & { person: PersonSummary | null };

export interface AuditQuery {
  limit?: number;
  offset?: number;
  entity?: string;
  entity_id?: string;
}

export interface UndoResult {
  ok: true;
  entity: string;
  entity_id: string | null;
}

export type FamilyPatch = Partial<Pick<Family, 'kind' | 'marriage_date' | 'marriage_place' | 'divorce_date' | 'notes'>>;

// v0.2 browsing: people filters, surname index, statistics.

export type PeopleSort = 'name' | 'birth' | '-birth' | 'updated';

export interface PeopleFilters {
  q?: string;
  surname?: string;
  place?: string;
  born_from?: number;
  born_to?: number;
  living?: boolean;
  sort?: PeopleSort;
  limit?: number;
  offset?: number;
}

export interface SurnameCount {
  surname: string;
  count: number;
}

export interface StatsDetails {
  by_decade: { decade: number; births: number; deaths: number }[];
  top_surnames: SurnameCount[];
  top_places: { place: string; count: number }[];
  avg_lifespan: number | null;
  oldest_ancestors: PersonSummary[];
  longest_lived: (PersonSummary & { age: number })[];
  max_generations: number;
  tasks_open: number;
  conflicts_open: number;
}

// Family invitations (owner creates, the invitee accepts on /convite/:token).
export type InviteRole = 'viewer' | 'editor';

export interface Invite {
  id: string;
  email: string | null;
  name: string | null;
  role: InviteRole;
  created_by: string | null;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  used_by: string | null;
}

export interface InviteInput {
  name?: string | null;
  email?: string | null;
  role: InviteRole;
  days?: number;
}

export interface CreatedInvite {
  invite: Invite;
  /** The one-time link; shown once. */
  url: string;
}

export interface InvitePreview {
  name: string | null;
  email: string | null;
  role: InviteRole;
  invited_by: string | null;
  tree_name: string | null;
}

export interface InviteAccept {
  email: string;
  name?: string | null;
  password: string;
}
