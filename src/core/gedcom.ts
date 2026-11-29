// GEDCOM 5.5 / 5.5.1 / 7.0 parsing, import (create or merge) and 5.5.1 export.
import { parseGedcomDate } from './dates.js';
import type { Repo } from './repo.js';
import { displayName, nameNorm, normalizeText, yearOfSort } from './rows.js';
import type { ChildRelation, ExternalIds, FamilyKind, ImportReport, Person, PersonInput, Sex } from './types.js';

// ---------------------------------------------------------------- parsing

export interface GedcomNode {
  level: number;
  xref: string | null;
  tag: string;
  value: string;
  children: GedcomNode[];
  line: number;
}

export interface GedcomDoc {
  head: GedcomNode | null;
  records: GedcomNode[];
  byXref: Map<string, GedcomNode>;
  charset: string | null;
  version: string | null;
  warnings: string[];
}

const LINE_RE = /^\s*(\d{1,2})\s+(?:(@[^@\s]+@)\s+)?([A-Za-z0-9_]+)(?: (.*))?$/;

export function parseGedcom(text: string): GedcomDoc {
  const warnings: string[] = [];
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = src.split(/\r\n|\r|\n/);
  const records: GedcomNode[] = [];
  const stack: GedcomNode[] = [];
  let bad = 0;
  let last: GedcomNode | null = null;

  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const m = raw.match(LINE_RE);
    if (!m) {
      bad++;
      // MyHeritage and hand-edited files break long notes across raw lines with no level or
      // CONT tag. Dropping them lost real text, so treat them as a continuation instead.
      if (last) {
        last.value += '\n' + raw.trimEnd();
        if (bad <= 5) warnings.push(`Linha ${i + 1} sem nível: juntada ao texto da linha anterior.`);
      } else if (bad <= 5) warnings.push(`Linha ${i + 1} ignorada: formato inválido.`);
      return;
    }
    const level = Number(m[1]);
    const tag = m[3]!.toUpperCase();
    let value = m[4] ?? '';
    if (!/^@[^@]+@$/.test(value)) value = value.replace(/@@/g, '@');

    if (tag === 'CONC' || tag === 'CONT') {
      const parent = stack[level - 1];
      if (parent) parent.value += (tag === 'CONT' ? '\n' : '') + value;
      return;
    }
    const node: GedcomNode = { level, xref: m[2] ?? null, tag, value, children: [], line: i + 1 };
    last = node;
    if (level === 0) {
      records.push(node);
      stack.length = 0;
      stack[0] = node;
      return;
    }
    let parentLevel = level - 1;
    while (parentLevel >= 0 && !stack[parentLevel]) parentLevel--;
    if (parentLevel < 0) {
      bad++;
      if (bad <= 5) warnings.push(`Linha ${i + 1} ignorada: nível sem registo.`);
      return;
    }
    if (parentLevel !== level - 1 && bad++ < 5) warnings.push(`Linha ${i + 1}: salto de nível.`);
    stack[parentLevel]!.children.push(node);
    stack.length = parentLevel + 1;
    stack[level] = node;
  });
  if (bad > 5) warnings.push(`${bad} linhas com problemas no total.`);

  const byXref = new Map<string, GedcomNode>();
  for (const r of records) if (r.xref) byXref.set(r.xref, r);
  const head = records.find((r) => r.tag === 'HEAD') ?? null;
  const charset = head ? (child(head, 'CHAR')?.value.trim().toUpperCase() ?? null) : null;
  const version = head ? (child(child(head, 'GEDC'), 'VERS')?.value.trim() ?? null) : null;
  if (charset === 'ANSEL') warnings.push('O ficheiro diz usar ANSEL; foi lido como UTF-8, pelo que alguns acentos podem estar errados.');
  return { head, records, byXref, charset, version, warnings };
}

function child(n: GedcomNode | null | undefined, tag: string): GedcomNode | undefined {
  return n?.children.find((c) => c.tag === tag);
}

function kids(n: GedcomNode | null | undefined, ...tags: string[]): GedcomNode[] {
  return n ? n.children.filter((c) => tags.includes(c.tag)) : [];
}

function val(n: GedcomNode | null | undefined, tag: string): string | null {
  const v = child(n, tag)?.value.trim();
  return v ? v : null;
}

function isPointer(v: string): boolean {
  return /^@[^@]+@$/.test(v.trim());
}

// ---------------------------------------------------------------- import model

interface MediaRef {
  file: string;
  title: string | null;
  form: string | null;
  primary: boolean;
  date: string | null;
  place: string | null;
  description: string | null;
}

interface CitationDraft {
  sourceXref: string | null;
  inlineTitle: string | null;
  page: string | null;
  quality: number | null;
  text: string | null;
}

interface EventDraft {
  type: string;
  custom_type: string | null;
  date: string | null;
  place: string | null;
  description: string | null;
  notes: string | null;
  citations: CitationDraft[];
  media: MediaRef[];
}

interface IndiDraft {
  xref: string;
  input: PersonInput & { external_ids: ExternalIds };
  events: EventDraft[];
  citations: CitationDraft[];
  media: MediaRef[];
  famc: { xref: string; pedi: string | null }[];
}

interface FamDraft {
  xref: string;
  husb: string | null;
  wife: string | null;
  kind: FamilyKind;
  marriage_date: string | null;
  marriage_place: string | null;
  divorce_date: string | null;
  notes: string | null;
  external_ids: ExternalIds;
  children: { xref: string; relation: ChildRelation | null }[];
  events: EventDraft[];
  citations: CitationDraft[];
  media: MediaRef[];
}

const PERSON_EVENT_TAGS = new Set([
  'BAPM', 'CHR', 'BURI', 'CREM', 'ADOP', 'BARM', 'BASM', 'BLES', 'CHRA', 'CONF', 'FCOM', 'ORDN', 'NATU', 'EMIG', 'IMMI',
  'CENS', 'PROB', 'WILL', 'GRAD', 'RETI', 'EVEN', 'RESI', 'OCCU', 'EDUC', 'MILI', 'RELI', 'TITL', 'NATI', 'DSCR',
  'PROP', 'CAST', 'IDNO', 'NCHI', 'NMR', 'SSN', 'FACT', '_MILT', '_DEG', '_ELEC', '_MDCL', '_EXCM', '_FUN', '_EMPLOY',
]);

const FAMILY_EVENT_TAGS = new Set(['ENGA', 'MARB', 'MARC', 'MARL', 'MARS', 'ANUL', 'DIVF', 'CENS', 'EVEN', 'RESI']);

function notesOf(doc: GedcomDoc, n: GedcomNode): string[] {
  return kids(n, 'NOTE')
    .map((x) => (isPointer(x.value) ? (doc.byXref.get(x.value.trim())?.value ?? '') : x.value))
    .map((s) => htmlToText(s).trim())
    .filter(Boolean);
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  agrave: 'à', Agrave: 'À', atilde: 'ã', otilde: 'õ', Atilde: 'Ã', Otilde: 'Õ', acirc: 'â', ecirc: 'ê', ocirc: 'ô',
  Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô', ccedil: 'ç', Ccedil: 'Ç', uuml: 'ü', ordm: 'º', ordf: 'ª',
};

// MyHeritage writes notes as HTML (<p>, &eacute;). Bios are markdown, so keep the text only.
export function htmlToText(s: string): string {
  if (!/<\/?[a-z][^>]*>|&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(s)) return s;
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (e, n: string) => ENTITIES[n] ?? e)
    .replace(/\n{3,}/g, '\n\n');
}

function mediaOf(doc: GedcomDoc, n: GedcomNode): MediaRef[] {
  const out: MediaRef[] = [];
  for (const o of kids(n, 'OBJE')) {
    const rec = isPointer(o.value) ? doc.byXref.get(o.value.trim()) : o;
    if (!rec) continue;
    const file = child(rec, 'FILE');
    if (!file || !file.value.trim()) continue;
    const yes = (x: GedcomNode | undefined) => !!x && /^(Y|YES|TRUE|1)$/i.test(x.value.trim());
    out.push({
      file: file.value.trim(),
      title: val(file, 'TITL') ?? val(rec, 'TITL') ?? val(o, 'TITL'),
      form: val(file, 'FORM') ?? val(rec, 'FORM'),
      primary: yes(child(o, '_PRIM')) || yes(child(rec, '_PRIM')),
      date: val(rec, 'DATE') ?? val(rec, '_DATE'),
      place: val(rec, 'PLAC') ?? val(rec, '_PLAC'),
      description: notesOf(doc, rec).join('\n\n') || null,
    });
  }
  const photo = child(n, '_PHOTO');
  if (photo && isPointer(photo.value)) {
    const rec = doc.byXref.get(photo.value.trim());
    const file = child(rec, 'FILE')?.value.trim();
    if (file) {
      const existing = out.find((m) => m.file === file);
      if (existing) existing.primary = true;
      else out.push({ file, title: val(child(rec, 'FILE'), 'TITL') ?? val(rec, 'TITL'), form: null, primary: true, date: null, place: null, description: null });
    }
  }
  return out;
}

function citationsOf(n: GedcomNode): CitationDraft[] {
  return kids(n, 'SOUR').map((s) => {
    const q = val(s, 'QUAY');
    const quality = q !== null && /^[0-3]$/.test(q) ? Number(q) : null;
    const data = child(s, 'DATA');
    const text = kids(data, 'TEXT').map((t) => t.value).join('\n') || kids(s, 'TEXT').map((t) => t.value).join('\n') || null;
    return isPointer(s.value)
      ? { sourceXref: s.value.trim(), inlineTitle: null, page: val(s, 'PAGE'), quality, text }
      : { sourceXref: null, inlineTitle: s.value.trim() || null, page: val(s, 'PAGE'), quality, text };
  });
}

function eventOf(doc: GedcomDoc, n: GedcomNode): EventDraft {
  const type = n.tag.startsWith('_') ? 'EVEN' : n.tag;
  const typeVal = val(n, 'TYPE');
  const custom = n.tag.startsWith('_') ? (typeVal ?? n.tag.slice(1)) : typeVal;
  const v = n.value.trim();
  return {
    type,
    custom_type: custom,
    date: val(n, 'DATE'),
    place: val(n, 'PLAC'),
    description: v && v !== 'Y' ? v : null,
    notes: notesOf(doc, n).join('\n\n') || null,
    citations: citationsOf(n),
    media: mediaOf(doc, n),
  };
}

function parseName(n: GedcomNode): { given: string | null; surname: string | null; nick: string | null; married: string | null } {
  const v = n.value;
  const m = v.match(/^([^/]*)\/([^/]*)\/?(.*)$/);
  let given = m ? m[1]!.trim() : v.trim();
  let surname = m ? m[2]!.trim() : '';
  const givn = val(n, 'GIVN');
  const surn = val(n, 'SURN');
  if (givn) given = givn;
  if (surn) surname = surn.replace(/,\s*/g, ' ');
  return {
    given: given || null,
    surname: surname || null,
    nick: val(n, 'NICK'),
    married: val(n, '_MARNM') ?? val(n, '_MARRNM') ?? val(n, '_AKA_MARNM'),
  };
}

function sexOf(v: string | null): Sex {
  const s = (v ?? '').trim().toUpperCase();
  return s === 'M' ? 'M' : s === 'F' ? 'F' : 'U';
}

function indiDraft(doc: GedcomDoc, n: GedcomNode): IndiDraft {
  const ext: ExternalIds = { gedcom_xref: n.xref! };
  const names = kids(n, 'NAME');
  let given: string | null = null, surname: string | null = null, nick: string | null = null, married: string | null = null;
  names.forEach((nm, i) => {
    const p = parseName(nm);
    const type = (val(nm, 'TYPE') ?? '').toLowerCase();
    if (i === 0) ({ given, surname, nick, married } = p);
    else if (type === 'married' && !married) married = p.surname;
    else if (!nick && type === 'aka') nick = [p.given, p.surname].filter(Boolean).join(' ') || null;
  });
  nick = nick ?? val(n, 'NICK');
  let birth_surname: string | null = null;
  if (married && married !== surname) {
    birth_surname = surname;
    surname = married;
  }

  const fs = val(n, '_FSFTID') ?? val(n, '_FSID');
  if (fs) ext.familysearch = fs;
  const mh = val(n, '_MHID');
  const rin = val(n, 'RIN');
  if (mh) ext.myheritage = mh;
  else if (rin && /^MH:/i.test(rin)) ext.myheritage = rin;
  const ap = val(n, '_APID');
  if (ap) ext.ancestry = ap;
  const uid = val(n, '_UID') ?? val(n, 'UID');
  if (uid) ext.uid = uid;
  const rfn = val(n, 'RFN');
  if (rfn) ext.rfn = rfn;
  const rz = val(n, '_RAIZES_ID');
  if (rz) ext.raizes = rz;

  const birt = child(n, 'BIRT');
  const deat = child(n, 'DEAT');
  const events: EventDraft[] = [];
  let occupation: string | null = null;
  const citations = citationsOf(n);
  for (const c of n.children) {
    if (c.tag === 'BIRT' && c === birt) citations.push(...citationsOf(c));
    else if (c.tag === 'DEAT' && c === deat) citations.push(...citationsOf(c));
    else if (c.tag === 'BIRT' || c.tag === 'DEAT' || PERSON_EVENT_TAGS.has(c.tag) || (c.tag.startsWith('_') && child(c, 'DATE'))) {
      const e = eventOf(doc, c);
      events.push(e);
      if (c.tag === 'OCCU' && !occupation && e.description) occupation = e.description;
    }
  }
  const bio = notesOf(doc, n).join('\n\n') || null;

  return {
    xref: n.xref!,
    input: {
      given_names: given, surname, birth_surname, nickname: nick, sex: sexOf(val(n, 'SEX')),
      birth_date: val(birt, 'DATE'), birth_place: val(birt, 'PLAC'),
      death_date: val(deat, 'DATE'), death_place: val(deat, 'PLAC'),
      is_living: deat ? false : null, occupation, bio, external_ids: ext,
    },
    events,
    citations,
    media: mediaOf(doc, n),
    famc: kids(n, 'FAMC').map((f) => ({ xref: f.value.trim(), pedi: val(f, 'PEDI') })),
  };
}

function relationOf(v: string | null): ChildRelation | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  if (['natural', 'birth', 'biological', 'bio'].includes(s)) return 'birth';
  if (s.startsWith('adopt')) return 'adopted';
  if (s.startsWith('step')) return 'step';
  if (s.startsWith('foster') || s === 'guardian') return 'foster';
  if (s === 'sealing') return 'birth';
  return 'unknown';
}

function famDraft(doc: GedcomDoc, n: GedcomNode): FamDraft {
  const marr = child(n, 'MARR');
  const div = child(n, 'DIV');
  const ext: ExternalIds = { gedcom_xref: n.xref! };
  const uid = val(n, '_UID');
  if (uid) ext.uid = uid;
  const rz = val(n, '_RAIZES_ID');
  if (rz) ext.raizes = rz;
  const kindTag = val(n, '_RAIZES_KIND');
  const kind: FamilyKind = kindTag === 'partners' ? 'partners' : marr ? 'married' : 'unknown';
  const events: EventDraft[] = [];
  const citations = citationsOf(n);
  if (marr) citations.push(...citationsOf(marr));
  for (const c of n.children) if (FAMILY_EVENT_TAGS.has(c.tag)) events.push(eventOf(doc, c));
  return {
    xref: n.xref!,
    husb: child(n, 'HUSB')?.value.trim() || null,
    wife: child(n, 'WIFE')?.value.trim() || null,
    kind,
    marriage_date: val(marr, 'DATE'),
    marriage_place: val(marr, 'PLAC'),
    divorce_date: div ? (val(div, 'DATE') ?? 'Y') : null,
    notes: notesOf(doc, n).join('\n\n') || null,
    external_ids: ext,
    children: kids(n, 'CHIL').map((c) => {
      const fr = relationOf(val(c, '_FREL'));
      const mr = relationOf(val(c, '_MREL'));
      const nonBirth = [fr, mr].find((r) => r && r !== 'birth');
      return { xref: c.value.trim(), relation: nonBirth ?? fr ?? mr ?? null };
    }),
    events,
    citations,
    media: mediaOf(doc, n),
  };
}

// ---------------------------------------------------------------- import

export interface ResolvedMedia {
  data: Buffer;
  name: string;
  mime: string;
}

export interface ImportOptions {
  mode?: 'merge' | 'replace';
  /** Audit actor for the import, e.g. `import:tree.ged`; defaults to the repo's actor. */
  actor?: string;
  /** Finds a media file by its OBJE FILE reference (path or URL). */
  mediaResolver?: (ref: string) => Promise<ResolvedMedia | null>;
  /** Stores media bytes and returns the content hash and the stored path relative to media/. */
  storeMedia?: (data: Buffer, name: string, mime: string) => Promise<{ sha256: string; file_name: string }>;
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', pdf: 'application/pdf', mp4: 'video/mp4', mp3: 'audio/mpeg',
};

export function mimeFromName(name: string, form?: string | null): string {
  const ext = (form || name.split(/[?#]/)[0]!.split('.').pop() || '').toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function baseName(ref: string): string {
  return ref.split(/[?#]/)[0]!.split(/[\\/]/).pop() || ref;
}

const FIELD_PT: Record<string, string> = {
  given_names: 'nomes próprios', surname: 'apelido', birth_surname: 'apelido de nascimento', nickname: 'alcunha',
  sex: 'sexo', birth_date: 'data de nascimento', birth_place: 'local de nascimento', death_date: 'data de óbito',
  death_place: 'local de óbito', occupation: 'profissão',
};

const CONFLICT_FIELDS = Object.keys(FIELD_PT) as (keyof typeof FIELD_PT)[];

function blank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

function sameValue(field: string, a: unknown, b: unknown): boolean {
  if (field.endsWith('_date')) {
    const sa = parseGedcomDate(a as string).sort;
    const sb = parseGedcomDate(b as string).sort;
    if (sa !== null && sb !== null) return sa === sb;
  }
  return normalizeText(String(a)) === normalizeText(String(b));
}

const EXT_MATCH_KEYS = ['familysearch', 'myheritage', 'ancestry', 'uid'] as const;

export async function importGedcom(repo: Repo, text: string, opts: ImportOptions = {}): Promise<ImportReport> {
  const doc = parseGedcom(text);
  const r = opts.actor ? repo.as(opts.actor) : repo;
  const report: ImportReport = {
    created: 0, updated: 0, families_created: 0, conflicts: 0, media_imported: 0, media_missing: 0, warnings: [...doc.warnings],
  };
  if (!doc.head) report.warnings.push('O ficheiro não tem cabeçalho HEAD; pode não ser GEDCOM.');

  const indis = doc.records.filter((x) => x.tag === 'INDI' && x.xref).map((x) => indiDraft(doc, x));
  const fams = doc.records.filter((x) => x.tag === 'FAM' && x.xref).map((x) => famDraft(doc, x));

  // Resolve media files first: the database work below runs in one synchronous transaction.
  const refs = new Map<string, MediaRef>();
  const collect = (list: MediaRef[]) => list.forEach((m) => refs.has(m.file) || refs.set(m.file, m));
  for (const i of indis) (collect(i.media), i.events.forEach((e) => collect(e.media)));
  for (const f of fams) (collect(f.media), f.events.forEach((e) => collect(e.media)));
  const stored = new Map<string, { sha256: string; file_name: string; mime: string; size: number; name: string }>();
  for (const [ref, m] of refs) {
    let res: ResolvedMedia | null = null;
    if (opts.mediaResolver && opts.storeMedia) {
      try {
        res = await opts.mediaResolver(ref);
      } catch (e) {
        report.warnings.push(`Media "${baseName(ref)}" não foi lida: ${(e as Error).message}`);
      }
    }
    if (!res) {
      report.media_missing++;
      continue;
    }
    const mime = res.mime || mimeFromName(res.name, m.form);
    const s = await opts.storeMedia!(res.data, res.name, mime);
    stored.set(ref, { ...s, mime, size: res.data.length, name: res.name || baseName(ref) });
  }
  if (report.media_missing && !opts.mediaResolver) {
    report.warnings.push(`${report.media_missing} ficheiros de media referidos no GEDCOM não foram importados (sem ficheiros anexos).`);
  }

  r.tx(() => {
    if (opts.mode === 'replace') r.softDeleteTree();
    const existingCount = r.stats().people;
    const merging = opts.mode !== 'replace' && existingCount > 0;

    const xrefToId = new Map<string, string>();
    const matched = new Set<string>(); // xrefs matched to existing people
    if (merging) matchPeople(r, indis, fams, xrefToId, matched);

    const sourceIds = new Map<string, string>();
    const sourceFor = (c: CitationDraft): string | null => {
      if (c.sourceXref) {
        const cached = sourceIds.get(c.sourceXref);
        if (cached) return cached;
        const rec = doc.byXref.get(c.sourceXref);
        if (!rec) return null;
        const title = val(rec, 'TITL') ?? val(rec, 'ABBR') ?? c.sourceXref;
        const existing = merging ? r.findSourceByTitle(title) : null;
        const repoRec = child(rec, 'REPO');
        const repoName = repoRec ? (isPointer(repoRec.value) ? val(doc.byXref.get(repoRec.value.trim()), 'NAME') : repoRec.value.trim() || null) : null;
        const id = existing?.id ?? r.createSource({
          title, author: val(rec, 'AUTH'), publication: val(rec, 'PUBL'), repository: repoName,
          url: val(rec, '_URL') ?? val(rec, '_LINK') ?? val(rec, 'WWW') ?? val(rec, 'URL'),
          notes: notesOf(doc, rec).join('\n\n') || kids(rec, 'TEXT').map((t) => t.value).join('\n') || null,
        }).id;
        sourceIds.set(c.sourceXref, id);
        return id;
      }
      if (!c.inlineTitle) return null;
      const key = `inline:${c.inlineTitle}`;
      const cached = sourceIds.get(key);
      if (cached) return cached;
      const id = (r.findSourceByTitle(c.inlineTitle) ?? r.createSource({ title: c.inlineTitle })).id;
      sourceIds.set(key, id);
      return id;
    };
    const cite = (list: CitationDraft[], target: { person_id?: string; family_id?: string; event_id?: string }) => {
      for (const c of list) {
        const sid = sourceFor(c);
        if (!sid) continue;
        const dup = r.listCitations({ source_id: sid, ...target }).some((x) => (x.page ?? '') === (c.page ?? ''));
        if (dup) continue;
        r.createCitation({ source_id: sid, ...target, page: c.page, quality: c.quality, text: c.text });
      }
    };
    const attach = (list: MediaRef[], target: { person_id?: string; family_id?: string; event_id?: string }) => {
      const linked: { id: string; primary: boolean; mime: string }[] = [];
      for (const m of list) {
        const s = stored.get(m.file);
        if (!s) continue;
        let media = r.getMediaBySha(s.sha256);
        if (!media) {
          media = r.createMedia({
            sha256: s.sha256, file_name: s.file_name, mime: s.mime, size: s.size, original_name: s.name,
            title: m.title, description: m.description, date: m.date, place: m.place,
          });
          report.media_imported++;
        }
        r.linkMedia(media.id, target);
        linked.push({ id: media.id, primary: m.primary, mime: media.mime });
      }
      return linked;
    };
    const addEvents = (list: EventDraft[], owner: { person_id?: string; family_id?: string }, dedupe: boolean) => {
      const existing = dedupe ? r.listEvents(owner) : [];
      for (const e of list) {
        const sort = parseGedcomDate(e.date).sort;
        const dup = existing.find(
          (x) => x.type === e.type && x.date_sort === sort && normalizeText(x.place) === normalizeText(e.place)
            && normalizeText(x.description) === normalizeText(e.description),
        );
        const ev = dup ?? r.createEvent({ ...owner, type: e.type, custom_type: e.custom_type, date: e.date, place: e.place, description: e.description, notes: e.notes });
        cite(e.citations, { event_id: ev.id });
        attach(e.media, { event_id: ev.id });
      }
    };

    // People
    for (const d of indis) {
      let id = xrefToId.get(d.xref);
      if (id && matched.has(d.xref)) {
        const changed = updateMatched(r, id, d.input, report);
        if (changed) report.updated++;
      } else {
        id = r.createPerson(d.input).id;
        xrefToId.set(d.xref, id);
        report.created++;
      }
      addEvents(d.events, { person_id: id }, matched.has(d.xref));
      cite(d.citations, { person_id: id });
      const linked = attach(d.media, { person_id: id });
      const person = r.getPerson(id)!;
      const primary = linked.find((l) => l.primary) ?? (!person.primary_media_id ? linked.find((l) => l.mime.startsWith('image/')) : undefined);
      if (primary && (primary.primary || !person.primary_media_id) && person.primary_media_id !== primary.id) r.setPrimaryMedia(id, primary.id);
    }

    // Families
    const pediOf = new Map<string, string>();
    for (const d of indis) for (const f of d.famc) if (f.pedi) pediOf.set(`${f.xref}|${d.xref}`, f.pedi);
    for (const f of fams) {
      const p1 = f.husb ? (xrefToId.get(f.husb) ?? null) : null;
      const p2 = f.wife ? (xrefToId.get(f.wife) ?? null) : null;
      if (f.husb && !p1) report.warnings.push(`Família ${f.xref}: pessoa ${f.husb} não existe no ficheiro.`);
      if (f.wife && !p2) report.warnings.push(`Família ${f.xref}: pessoa ${f.wife} não existe no ficheiro.`);
      const children = f.children
        .map((c) => ({
          id: xrefToId.get(c.xref),
          relation: c.relation ?? relationOf(pediOf.get(`${f.xref}|${c.xref}`) ?? null) ?? 'birth',
        }))
        .filter((c): c is { id: string; relation: ChildRelation } => !!c.id && c.id !== p1 && c.id !== p2);
      if (!p1 && !p2 && children.length === 0) continue;
      const partners = p1 && p1 === p2 ? [p1, null] : [p1, p2];

      let famId = merging ? findFamily(r, partners[0] ?? null, partners[1] ?? null, children.map((c) => c.id)) : null;
      if (famId) {
        const fam = r.getFamily(famId)!;
        const fill: Record<string, unknown> = {};
        for (const k of ['marriage_date', 'marriage_place', 'divorce_date', 'notes'] as const) if (blank(fam[k]) && !blank(f[k])) fill[k] = f[k];
        if (fam.kind === 'unknown' && f.kind !== 'unknown') fill.kind = f.kind;
        const extra = Object.fromEntries(Object.entries(f.external_ids).filter(([k]) => !(k in fam.external_ids)));
        if (Object.keys(extra).length) fill.external_ids = { ...fam.external_ids, ...extra };
        if (!fam.partner1_id && partners[0] && fam.partner2_id !== partners[0]) fill.partner1_id = partners[0];
        if (!fam.partner2_id && partners[1] && fam.partner1_id !== partners[1]) fill.partner2_id = partners[1];
        if (Object.keys(fill).length) r.updateFamily(famId, fill);
        for (const c of children) if (!fam.children.some((x) => x.child_id === c.id)) r.addChild(famId, c.id, c.relation);
      } else {
        famId = r.createFamily({
          partner1_id: partners[0] ?? null, partner2_id: partners[1] ?? null, kind: f.kind, marriage_date: f.marriage_date,
          marriage_place: f.marriage_place, divorce_date: f.divorce_date, notes: f.notes, external_ids: f.external_ids,
          children: children.map((c) => ({ child_id: c.id, relation: c.relation })),
        }).id;
        report.families_created++;
      }
      addEvents(f.events, { family_id: famId }, merging);
      cite(f.citations, { family_id: famId });
      attach(f.media, { family_id: famId });
    }

    r.logAudit('import', 'gedcom', null, null, { mode: opts.mode ?? 'merge', version: doc.version, ...report });
  });
  return report;
}

/** Fills empty fields of an existing person; differing values become "Conflito: …" research tasks. */
function updateMatched(r: Repo, id: string, input: PersonInput & { external_ids: ExternalIds }, report: ImportReport): boolean {
  const cur = r.getPerson(id)!;
  const patch: PersonInput = {};
  for (const k of CONFLICT_FIELDS) {
    const mine = cur[k as keyof Person];
    const theirs = input[k as keyof PersonInput];
    if (blank(theirs) || (k === 'sex' && theirs === 'U')) continue;
    if (blank(mine) || (k === 'sex' && mine === 'U')) {
      (patch as Record<string, unknown>)[k] = theirs;
    } else if (!sameValue(k, mine, theirs)) {
      const title = `Conflito: ${FIELD_PT[k]} de ${displayName(cur)}`;
      const notes = `Valor atual: ${String(mine)}\nValor importado: ${String(theirs)}`;
      const dup = r.listTasks({ person_id: id }).some((t) => t.title === title && t.notes === notes);
      if (!dup) {
        r.createTask({ person_id: id, title, notes });
        report.conflicts++;
      }
    }
  }
  if (blank(cur.bio) && !blank(input.bio)) patch.bio = input.bio;
  if (cur.is_living === null && input.is_living !== null && input.is_living !== undefined) patch.is_living = input.is_living;
  const extra = Object.fromEntries(Object.entries(input.external_ids).filter(([k, v]) => v && !(k in cur.external_ids)));
  if (Object.keys(extra).length) patch.external_ids = { ...cur.external_ids, ...extra };
  if (Object.keys(patch).length === 0) return false;
  r.updatePerson(id, patch);
  return true;
}

function findFamily(r: Repo, p1: string | null, p2: string | null, childIds: string[]): string | null {
  const partners = [p1, p2].filter((x): x is string => !!x);
  const pool = partners.length
    ? r.familiesAsPartner(partners[0]!)
    : childIds.flatMap((c) => r.familiesAsChild(c).map((x) => x.family));
  const shares = (f: { children: { child_id: string }[] }) => f.children.some((c) => childIds.includes(c.child_id));
  for (const f of pool) {
    const fp = [f.partner1_id, f.partner2_id].filter((x): x is string => !!x);
    if (partners.length === 2 && fp.length === 2 && partners.every((p) => fp.includes(p))) return f.id;
    if (partners.length === 1 && fp.length === 1 && fp[0] === partners[0]) return f.id;
    if (partners.length === 1 && shares(f)) return f.id;
    if (partners.length === 2 && fp.length === 1 && partners.includes(fp[0]!) && shares(f)) return f.id;
    if (partners.length === 0 && fp.length === 0 && shares(f)) return f.id;
  }
  return null;
}

/**
 * Merge-mode matching: external ids first, then the file's own xref with the same name,
 * then (normalised name + birth year ± 2 + a matching parent or spouse), repeated until stable.
 */
function matchPeople(r: Repo, indis: IndiDraft[], fams: FamDraft[], xrefToId: Map<string, string>, matched: Set<string>): void {
  interface Existing { id: string; norm: string; year: number | null; ext: ExternalIds }
  const rows = r.db
    .prepare('SELECT id, name_norm, birth_date_sort, external_ids FROM person WHERE deleted_at IS NULL')
    .all() as { id: string; name_norm: string; birth_date_sort: number | null; external_ids: string }[];
  const existing: Existing[] = rows.map((x) => ({ id: x.id, norm: x.name_norm, year: yearOfSort(x.birth_date_sort), ext: JSON.parse(x.external_ids || '{}') }));
  const byId = new Map(existing.map((e) => [e.id, e]));
  const byExt = new Map<string, string>();
  const byName = new Map<string, Existing[]>();
  for (const e of existing) {
    for (const k of EXT_MATCH_KEYS) if (e.ext[k]) byExt.set(`${k}:${e.ext[k]}`, e.id);
    if (e.norm) byName.set(e.norm, [...(byName.get(e.norm) ?? []), e]);
  }
  const taken = new Set<string>();
  const assign = (xref: string, id: string) => {
    xrefToId.set(xref, id);
    matched.add(xref);
    taken.add(id);
  };
  const yearOk = (a: number | null, b: number | null) => a === null || b === null || Math.abs(a - b) <= 2;
  const info = new Map(indis.map((d) => [d.xref, {
    norm: nameNorm(d.input.given_names, d.input.surname),
    normBirth: d.input.birth_surname ? nameNorm(d.input.given_names, d.input.birth_surname) : null,
    year: parseGedcomDate(d.input.birth_date).year,
  }]));

  // 1. strong ids
  for (const d of indis) {
    const rz = d.input.external_ids.raizes;
    if (rz && byId.has(rz) && !taken.has(rz)) {
      assign(d.xref, rz);
      continue;
    }
    for (const k of EXT_MATCH_KEYS) {
      const v = d.input.external_ids[k];
      const id = v ? byExt.get(`${k}:${v}`) : undefined;
      if (id && !taken.has(id)) {
        assign(d.xref, id);
        break;
      }
    }
  }
  // 2. same file xref and same name (re-import of the same export)
  for (const d of indis) {
    if (matched.has(d.xref)) continue;
    const me = info.get(d.xref)!;
    const hit = existing.find((e) => !taken.has(e.id) && e.ext.gedcom_xref === d.xref && (e.norm === me.norm || e.norm === me.normBirth) && yearOk(e.year, me.year));
    if (hit) assign(d.xref, hit.id);
  }

  // 3. name + year + a matching relative
  const fileRel = new Map<string, Set<string>>();
  const rel = (a: string, b: string) => fileRel.set(a, (fileRel.get(a) ?? new Set()).add(b));
  for (const f of fams) {
    const ps = [f.husb, f.wife].filter((x): x is string => !!x);
    if (ps.length === 2) (rel(ps[0]!, ps[1]!), rel(ps[1]!, ps[0]!));
    for (const c of f.children) for (const p of ps) (rel(c.xref, p), rel(p, c.xref));
  }
  const dbRel = (id: string): Set<string> => {
    const out = new Set<string>(r.parentIds(id));
    for (const f of r.familiesAsPartner(id)) {
      for (const p of [f.partner1_id, f.partner2_id]) if (p && p !== id) out.add(p);
      for (const c of f.children) out.add(c.child_id);
    }
    return out;
  };
  const candidates = (xref: string): Existing[] => {
    const me = info.get(xref);
    if (!me) return [];
    const pool = [...(byName.get(me.norm) ?? []), ...(me.normBirth ? (byName.get(me.normBirth) ?? []) : [])];
    return pool.filter((e) => !taken.has(e.id) && yearOk(e.year, me.year));
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const d of indis) {
      if (matched.has(d.xref)) continue;
      for (const c of candidates(d.xref)) {
        const related = dbRel(c.id);
        const ok = [...(fileRel.get(d.xref) ?? [])].some((rx) => {
          const known = xrefToId.get(rx);
          if (known) return related.has(known);
          return candidates(rx).some((rc) => related.has(rc.id));
        });
        if (ok) {
          assign(d.xref, c.id);
          changed = true;
          break;
        }
      }
    }
  }
}

// ---------------------------------------------------------------- export

const MAX_LINE = 200;

class Writer {
  lines: string[] = [];

  line(level: number, tag: string, value?: string | null, xref?: string): void {
    const head = `${level}${xref ? ` ${xref}` : ''} ${tag}`;
    if (value === undefined || value === null || value === '') {
      this.lines.push(head);
      return;
    }
    const pointer = /^@[^@]+@$/.test(value);
    const parts = String(value).split(/\r\n|\r|\n/);
    parts.forEach((part, i) => {
      const text = pointer ? part : part.replace(/@/g, '@@');
      const chunks = splitChunks(text);
      chunks.forEach((c, j) => {
        if (i === 0 && j === 0) this.lines.push(c ? `${head} ${c}` : head);
        else if (j === 0) this.lines.push(`${level + 1} CONT${c ? ' ' + c : ''}`);
        else this.lines.push(`${level + 1} CONC ${c}`);
      });
    });
  }

  toString(): string {
    return this.lines.join('\n') + '\n';
  }
}

/** Splits long text for CONC without breaking next to a space (readers may trim it). */
function splitChunks(s: string): string[] {
  if (s.length <= MAX_LINE) return [s];
  const out: string[] = [];
  let rest = s;
  while (rest.length > MAX_LINE) {
    let cut = MAX_LINE;
    while (cut > MAX_LINE / 2 && (rest[cut] === ' ' || rest[cut - 1] === ' ')) cut--;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  out.push(rest);
  return out;
}

const REL_TO_GEDCOM: Record<ChildRelation, string | null> = {
  birth: null, adopted: 'Adopted', step: 'Step', foster: 'Foster', unknown: null,
};

const PEDI: Partial<Record<ChildRelation, string>> = { adopted: 'adopted', foster: 'foster' };

function formOf(mime: string, file: string): string {
  const ext = file.split('.').pop()?.toLowerCase();
  if (ext && ext.length <= 4) return ext;
  return mime.split('/')[1] ?? 'bin';
}

export interface ExportOptions {
  /** Version string written to HEAD.SOUR.VERS. */
  version?: string;
}

/** GEDCOM 5.5.1 UTF-8 for the whole tree; OBJE FILE paths are `media/<file_name>`. */
export function exportGedcom(repo: Repo, opts: ExportOptions = {}): string {
  const w = new Writer();
  const db = repo.db;
  const people = repo.allPersonIds().map((id) => repo.getPerson(id)!);
  const families = repo.listFamilies().filter((f) => {
    const ok = (id: string | null) => !!id && !!repo.getPerson(id);
    return ok(f.partner1_id) || ok(f.partner2_id) || f.children.length > 0;
  });
  const indiX = new Map(people.map((p, i) => [p.id, `@I${i + 1}@`]));
  const famX = new Map(families.map((f, i) => [f.id, `@F${i + 1}@`]));
  const sources = repo.listSources();
  const srcX = new Map(sources.map((s, i) => [s.id, `@S${i + 1}@`]));
  const media = (db.prepare('SELECT id FROM media ORDER BY created_at, rowid').all() as { id: string }[]).map((m) => repo.getMedia(m.id)!);
  const objX = new Map(media.map((m, i) => [m.id, `@O${i + 1}@`]));
  const repos = [...new Set(sources.map((s) => s.repository).filter((x): x is string => !!x))];
  const repoX = new Map(repos.map((name, i) => [name, `@R${i + 1}@`]));

  const today = new Date();
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  w.line(0, 'HEAD');
  w.line(1, 'SOUR', 'RAIZES');
  w.line(2, 'NAME', 'Raízes');
  if (opts.version) w.line(2, 'VERS', opts.version);
  w.line(1, 'DATE', `${today.getUTCDate()} ${MONTHS[today.getUTCMonth()]} ${today.getUTCFullYear()}`);
  w.line(1, 'SUBM', '@U1@');
  w.line(1, 'GEDC');
  w.line(2, 'VERS', '5.5.1');
  w.line(2, 'FORM', 'LINEAGE-LINKED');
  w.line(1, 'CHAR', 'UTF-8');
  w.line(0, 'SUBM', undefined, '@U1@');
  w.line(1, 'NAME', 'Raízes');

  const citations = (level: number, filter: { person_id?: string; family_id?: string; event_id?: string }) => {
    for (const c of repo.listCitations(filter)) {
      if (filter.person_id && c.event_id) continue;
      const x = srcX.get(c.source_id);
      if (!x) continue;
      w.line(level, 'SOUR', x);
      if (c.page) w.line(level + 1, 'PAGE', c.page);
      if (c.text) {
        w.line(level + 1, 'DATA');
        w.line(level + 2, 'TEXT', c.text);
      }
      if (c.quality !== null) w.line(level + 1, 'QUAY', String(c.quality));
    }
  };
  const objes = (level: number, filter: { person_id?: string; family_id?: string; event_id?: string }, primaryId?: string | null) => {
    const col = filter.person_id ? 'person_id' : filter.family_id ? 'family_id' : 'event_id';
    const id = filter.person_id ?? filter.family_id ?? filter.event_id;
    const rows = db.prepare(`SELECT media_id FROM media_link WHERE ${col} = ? ORDER BY rowid`).all(id) as { media_id: string }[];
    for (const r of rows) {
      const x = objX.get(r.media_id);
      if (!x) continue;
      w.line(level, 'OBJE', x);
      if (primaryId && r.media_id === primaryId) w.line(level + 1, '_PRIM', 'Y');
    }
  };
  const events = (level: number, owner: { person_id?: string; family_id?: string }) => {
    for (const e of repo.listEvents(owner)) {
      const tag = /^[A-Z_][A-Z0-9_]{1,30}$/.test(e.type) ? e.type : 'EVEN';
      w.line(level, tag, e.description);
      if (e.custom_type) w.line(level + 1, 'TYPE', e.custom_type);
      else if (tag !== e.type) w.line(level + 1, 'TYPE', e.type);
      if (e.date) w.line(level + 1, 'DATE', e.date);
      if (e.place) w.line(level + 1, 'PLAC', e.place);
      if (e.notes) w.line(level + 1, 'NOTE', e.notes);
      citations(level + 1, { event_id: e.id });
      objes(level + 1, { event_id: e.id });
    }
  };

  for (const p of people) {
    w.line(0, 'INDI', undefined, indiX.get(p.id));
    const birthSurname = p.birth_surname || p.surname;
    w.line(1, 'NAME', `${p.given_names ?? ''} /${birthSurname ?? ''}/`.trim());
    if (p.given_names) w.line(2, 'GIVN', p.given_names);
    if (birthSurname) w.line(2, 'SURN', birthSurname);
    if (p.nickname) w.line(2, 'NICK', p.nickname);
    if (p.birth_surname && p.surname && p.birth_surname !== p.surname) w.line(2, '_MARNM', p.surname);
    w.line(1, 'SEX', p.sex);
    if (p.birth_date || p.birth_place) {
      w.line(1, 'BIRT');
      if (p.birth_date) w.line(2, 'DATE', p.birth_date);
      if (p.birth_place) w.line(2, 'PLAC', p.birth_place);
    }
    if (p.death_date || p.death_place) {
      w.line(1, 'DEAT');
      if (p.death_date) w.line(2, 'DATE', p.death_date);
      if (p.death_place) w.line(2, 'PLAC', p.death_place);
    } else if (p.is_living === false) {
      w.line(1, 'DEAT', 'Y');
    }
    const evs = repo.listEvents({ person_id: p.id });
    if (p.occupation && !evs.some((e) => e.type === 'OCCU' && e.description === p.occupation)) w.line(1, 'OCCU', p.occupation);
    events(1, { person_id: p.id });
    if (p.bio) w.line(1, 'NOTE', p.bio);
    const ext = p.external_ids;
    if (ext.familysearch) w.line(1, '_FSFTID', ext.familysearch);
    if (ext.myheritage) w.line(1, '_MHID', ext.myheritage);
    if (ext.ancestry) w.line(1, '_APID', ext.ancestry);
    if (ext.uid) w.line(1, '_UID', ext.uid);
    if (ext.rfn) w.line(1, 'RFN', ext.rfn);
    w.line(1, '_RAIZES_ID', p.id);
    objes(1, { person_id: p.id }, p.primary_media_id);
    citations(1, { person_id: p.id });
    for (const { family, relation } of repo.familiesAsChild(p.id)) {
      const x = famX.get(family.id);
      if (!x) continue;
      w.line(1, 'FAMC', x);
      const pedi = PEDI[relation];
      if (pedi) w.line(2, 'PEDI', pedi);
    }
    for (const f of repo.familiesAsPartner(p.id)) {
      const x = famX.get(f.id);
      if (x) w.line(1, 'FAMS', x);
    }
  }

  for (const f of families) {
    w.line(0, 'FAM', undefined, famX.get(f.id));
    const a = f.partner1_id ? repo.getPerson(f.partner1_id) : null;
    const b = f.partner2_id ? repo.getPerson(f.partner2_id) : null;
    let [husb, wife] = [a, b];
    if ((a?.sex === 'F' && b?.sex !== 'F') || (b?.sex === 'M' && a?.sex !== 'M')) [husb, wife] = [b, a];
    if (husb) w.line(1, 'HUSB', indiX.get(husb.id));
    if (wife) w.line(1, 'WIFE', indiX.get(wife.id));
    for (const c of f.children) {
      const x = indiX.get(c.child_id);
      if (!x) continue;
      w.line(1, 'CHIL', x);
      const rel = REL_TO_GEDCOM[c.relation];
      if (rel) {
        if (husb) w.line(2, '_FREL', rel);
        if (wife) w.line(2, '_MREL', rel);
      }
    }
    if (f.kind === 'married' || f.marriage_date || f.marriage_place) {
      if (f.marriage_date || f.marriage_place) {
        w.line(1, 'MARR');
        if (f.marriage_date) w.line(2, 'DATE', f.marriage_date);
        if (f.marriage_place) w.line(2, 'PLAC', f.marriage_place);
      } else w.line(1, 'MARR', 'Y');
    }
    if (f.kind === 'partners') w.line(1, '_RAIZES_KIND', 'partners');
    if (f.divorce_date) {
      if (f.divorce_date === 'Y') w.line(1, 'DIV', 'Y');
      else {
        w.line(1, 'DIV');
        w.line(2, 'DATE', f.divorce_date);
      }
    }
    events(1, { family_id: f.id });
    if (f.notes) w.line(1, 'NOTE', f.notes);
    if (f.external_ids.uid) w.line(1, '_UID', f.external_ids.uid);
    w.line(1, '_RAIZES_ID', f.id);
    objes(1, { family_id: f.id });
    citations(1, { family_id: f.id });
  }

  for (const s of sources) {
    w.line(0, 'SOUR', undefined, srcX.get(s.id));
    w.line(1, 'TITL', s.title);
    if (s.author) w.line(1, 'AUTH', s.author);
    if (s.publication) w.line(1, 'PUBL', s.publication);
    if (s.repository) w.line(1, 'REPO', repoX.get(s.repository));
    if (s.url) w.line(1, '_URL', s.url);
    if (s.notes) w.line(1, 'NOTE', s.notes);
  }
  for (const [name, x] of repoX) {
    w.line(0, 'REPO', undefined, x);
    w.line(1, 'NAME', name);
  }
  for (const m of media) {
    w.line(0, 'OBJE', undefined, objX.get(m.id));
    w.line(1, 'FILE', `media/${m.file_name}`);
    w.line(2, 'FORM', formOf(m.mime, m.file_name));
    if (m.title) w.line(2, 'TITL', m.title);
    if (m.date) w.line(1, '_DATE', m.date);
    if (m.place) w.line(1, '_PLAC', m.place);
    if (m.description) w.line(1, 'NOTE', m.description);
  }
  w.line(0, 'TRLR');
  return w.toString();
}
