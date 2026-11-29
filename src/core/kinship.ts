// Kinship between two people: blood relationship via lowest common ancestors, spouses and in-laws,
// labelled in Portuguese (pt-PT, gendered by b's sex) and English.
import type { Db } from './db.js';
import { bloodParents } from './rows.js';
import type { Kinship, Sex } from './types.js';

type Source = Db | { db: Db };

function dbOf(s: Source): Db {
  return 'db' in s && typeof (s as { db: Db }).db?.prepare === 'function' ? (s as { db: Db }).db : (s as Db);
}

const MAX_GENERATIONS = 40;

interface Up {
  dist: number;
  prev: string | null; // next person towards the start
}

function ancestors(db: Db, start: string): Map<string, Up> {
  const out = new Map<string, Up>([[start, { dist: 0, prev: null }]]);
  let frontier = [start];
  for (let g = 1; g <= MAX_GENERATIONS && frontier.length; g++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const p of bloodParents(db, id)) {
        if (!out.has(p)) {
          out.set(p, { dist: g, prev: id });
          next.push(p);
        }
      }
    }
    frontier = next;
  }
  return out;
}

function chain(map: Map<string, Up>, from: string): string[] {
  // from an ancestor back down to the start
  const out: string[] = [];
  let cur: string | null = from;
  while (cur) {
    out.push(cur);
    cur = map.get(cur)!.prev;
  }
  return out;
}

interface Blood {
  common: string[];
  g: [number, number];
  path: string[];
}

function bloodRelation(db: Db, a: string, b: string): Blood | null {
  const ua = ancestors(db, a);
  const ub = ancestors(db, b);
  let best = Infinity;
  for (const [id, x] of ua) {
    const y = ub.get(id);
    if (y) best = Math.min(best, x.dist + y.dist);
  }
  if (best === Infinity) return null;
  const common: string[] = [];
  let g: [number, number] = [0, 0];
  for (const [id, x] of ua) {
    const y = ub.get(id);
    if (y && x.dist + y.dist === best) {
      if (common.length === 0) g = [x.dist, y.dist];
      if (x.dist === g[0]) common.push(id);
    }
  }
  const lca = common[0]!;
  const up = chain(ua, lca).reverse(); // a .. lca
  const down = chain(ub, lca); // lca .. b
  return { common, g, path: [...up, ...down.slice(1)] };
}

interface SpouseLink {
  id: string;
  kind: string;
  divorced: boolean;
}

function spouses(db: Db, id: string): SpouseLink[] {
  const rows = db
    .prepare(
      `SELECT CASE WHEN f.partner1_id = ? THEN f.partner2_id ELSE f.partner1_id END AS other, f.kind, f.divorce_date
       FROM family f WHERE f.deleted_at IS NULL AND (f.partner1_id = ? OR f.partner2_id = ?)`,
    )
    .all(id, id, id) as { other: string | null; kind: string; divorce_date: string | null }[];
  return rows
    .filter((r) => r.other && db.prepare('SELECT 1 FROM person WHERE id = ? AND deleted_at IS NULL').get(r.other))
    .map((r) => ({ id: r.other!, kind: r.kind, divorced: !!r.divorce_date }));
}

function sexOf(db: Db, id: string): Sex {
  const r = db.prepare('SELECT sex FROM person WHERE id = ?').get(id) as { sex: Sex } | undefined;
  return r?.sex ?? 'U';
}

function exists(db: Db, id: string): boolean {
  return !!db.prepare('SELECT 1 FROM person WHERE id = ? AND deleted_at IS NULL').get(id);
}

// ---------------------------------------------------------------- labels

const g3 = (sex: Sex, m: string, f: string, u = m) => (sex === 'F' ? f : sex === 'M' ? m : u);

const PT_ORD = ['', '1.º', '2.º', '3.º', '4.º', '5.º'];
function ptOrdinal(n: number): string {
  return PT_ORD[n] ?? `${n}.º`;
}

function ptAncestor(n: number, sex: Sex): string {
  const f = sex === 'F';
  switch (n) {
    case 1: return f ? 'mãe' : 'pai';
    case 2: return f ? 'avó' : 'avô';
    case 3: return f ? 'bisavó' : 'bisavô';
    case 4: return f ? 'trisavó' : 'trisavô';
    case 5: return f ? 'tetravó' : 'tetravô';
    default: return `${ptOrdinal(n - 1)} ${f ? 'avó' : 'avô'}`;
  }
}

function ptDescendant(n: number, sex: Sex): string {
  const f = sex === 'F';
  switch (n) {
    case 1: return f ? 'filha' : 'filho';
    case 2: return f ? 'neta' : 'neto';
    case 3: return f ? 'bisneta' : 'bisneto';
    case 4: return f ? 'trineta' : 'trineto';
    case 5: return f ? 'tetraneta' : 'tetraneto';
    default: return `${ptOrdinal(n - 1)} ${f ? 'neta' : 'neto'}`;
  }
}

function enGreat(n: number): string {
  // n = number of "great"s
  if (n <= 0) return '';
  if (n === 1) return 'great-';
  if (n === 2) return 'great-great-';
  return `${enOrdinal(n)} great-`;
}

function enOrdinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
}

function enAncestor(n: number, sex: Sex): string {
  const base = g3(sex, 'father', 'mother', 'parent');
  if (n === 1) return base;
  return `${enGreat(n - 2)}grand${base}`;
}

function enDescendant(n: number, sex: Sex): string {
  const base = g3(sex, 'son', 'daughter', 'child');
  if (n === 1) return base;
  return `${enGreat(n - 2)}grand${base}`;
}

const PT_TIMES = ['', 'uma vez', 'duas vezes', 'três vezes', 'quatro vezes', 'cinco vezes'];
const EN_TIMES = ['', 'once', 'twice'];
const PT_DEGREE = ['', '', 'segundo', 'terceiro', 'quarto', 'quinto', 'sexto', 'sétimo', 'oitavo', 'nono', 'décimo'];

function bloodLabels(g: [number, number], sex: Sex, half: boolean): { pt: string; en: string } {
  const [ga, gb] = g;
  if (ga === 0) return { pt: ptDescendant(gb, sex), en: enDescendant(gb, sex) };
  if (gb === 0) return { pt: ptAncestor(ga, sex), en: enAncestor(ga, sex) };
  if (ga === 1 && gb === 1) {
    const pt = g3(sex, 'irmão', 'irmã');
    const en = g3(sex, 'brother', 'sister', 'sibling');
    return half ? { pt: `meio-${pt}`, en: `half-${en}` } : { pt, en };
  }
  if (ga === 1) {
    // b descends from a's sibling: sobrinho, sobrinho-neto, sobrinho-bisneto…
    const pt = gb === 2 ? g3(sex, 'sobrinho', 'sobrinha') : `${g3(sex, 'sobrinho', 'sobrinha')}-${ptDescendant(gb - 1, sex)}`;
    const base = g3(sex, 'nephew', 'niece', 'nibling');
    const en = `${enGreat(gb - 2)}${base}`;
    return { pt, en };
  }
  if (gb === 1) {
    // b is a sibling of a's ancestor: tio, tio-avô, tio-bisavô…
    const pt = ga === 2 ? g3(sex, 'tio', 'tia') : `${g3(sex, 'tio', 'tia')}-${ptAncestor(ga - 1, sex)}`;
    const base = g3(sex, 'uncle', 'aunt', 'uncle/aunt');
    const en = `${enGreat(ga - 2)}${base}`;
    return { pt, en };
  }
  const degree = Math.min(ga, gb) - 1;
  const removed = Math.abs(ga - gb);
  const f = sex === 'F';
  let pt = degree === 1 ? (f ? 'prima direita' : 'primo direito') : `${f ? 'prima' : 'primo'} em ${PT_DEGREE[degree] ?? `${degree}.º`} grau`;
  if (removed) pt += `, ${PT_TIMES[removed] ?? `${removed} vezes`} ${f ? 'removida' : 'removido'}`;
  let en = `${enOrdinal(degree).replace(/^1st$/, 'first').replace(/^2nd$/, 'second').replace(/^3rd$/, 'third')} cousin`;
  if (removed) en += ` ${EN_TIMES[removed] ?? `${removed} times`} removed`;
  return { pt, en };
}

function spouseLabels(sex: Sex, kind: string, divorced: boolean): { pt: string; en: string } {
  let pt: string;
  let en: string;
  if (kind === 'partners') {
    pt = g3(sex, 'companheiro', 'companheira');
    en = 'partner';
  } else {
    pt = g3(sex, 'marido', 'mulher', 'cônjuge');
    en = g3(sex, 'husband', 'wife', 'spouse');
  }
  return divorced ? { pt: `ex-${pt}`, en: `ex-${en}` } : { pt, en };
}

function isHalfSibling(db: Db, a: string, b: string, common: string[]): boolean {
  const pa = bloodParents(db, a);
  const pb = bloodParents(db, b);
  return common.length === 1 && (pa.length > 1 || pb.length > 1);
}

// ---------------------------------------------------------------- main

const NONE: Kinship = {
  kind: 'none', path: [], common_ancestors: [], generations: null,
  label_pt: 'sem parentesco conhecido', label_en: 'no known relationship',
};

/** The relationship of b to a ("b is a's …"). */
export function relationship(src: Source, aId: string, bId: string): Kinship {
  const db = dbOf(src);
  if (!exists(db, aId) || !exists(db, bId)) return { ...NONE };
  const sexB = sexOf(db, bId);
  if (aId === bId) {
    return { kind: 'self', path: [aId], common_ancestors: [], generations: [0, 0], label_pt: 'o próprio', label_en: 'self' };
  }

  const sp = spouses(db, aId).filter((s) => s.id === bId);
  if (sp.length) {
    const cur = sp.find((s) => !s.divorced) ?? sp[0]!;
    const l = spouseLabels(sexB, cur.kind, cur.divorced);
    return { kind: 'spouse', path: [aId, bId], common_ancestors: [], generations: null, label_pt: l.pt, label_en: l.en };
  }

  const blood = bloodRelation(db, aId, bId);
  if (blood) {
    const half = blood.g[0] === 1 && blood.g[1] === 1 && isHalfSibling(db, aId, bId, blood.common);
    const l = bloodLabels(blood.g, sexB, half);
    return {
      kind: 'blood', path: blood.path, common_ancestors: blood.common, generations: blood.g,
      label_pt: l.pt, label_en: l.en,
    };
  }

  // In-laws: b is a blood relative of a's spouse, or the spouse of a's blood relative.
  type Cand = { total: number; k: Kinship };
  const cands: Cand[] = [];
  for (const s of spouses(db, aId)) {
    const r = bloodRelation(db, s.id, bId);
    if (!r) continue;
    const l = inLawViaSpouse(r.g, sexB);
    cands.push({
      total: r.g[0] + r.g[1],
      k: { kind: 'in-law', path: [aId, ...r.path], common_ancestors: r.common, generations: r.g, label_pt: l.pt, label_en: l.en },
    });
  }
  for (const s of spouses(db, bId)) {
    const r = bloodRelation(db, aId, s.id);
    if (!r) continue;
    const l = inLawViaRelative(r.g, sexB);
    cands.push({
      total: r.g[0] + r.g[1],
      k: { kind: 'in-law', path: [...r.path, bId], common_ancestors: r.common, generations: r.g, label_pt: l.pt, label_en: l.en },
    });
  }
  if (cands.length) {
    cands.sort((x, y) => x.total - y.total);
    return cands[0]!.k;
  }
  return { ...NONE };
}

const AFFINITY = { pt: 'parente por afinidade', en: 'relative by marriage' };

/** b is a blood relative of a's spouse; g is (spouse→lca, b→lca). */
function inLawViaSpouse(g: [number, number], sex: Sex): { pt: string; en: string } {
  const [gs, gb] = g;
  if (gs === 1 && gb === 0) return { pt: g3(sex, 'sogro', 'sogra'), en: g3(sex, 'father-in-law', 'mother-in-law', 'parent-in-law') };
  if (gs === 1 && gb === 1) return { pt: g3(sex, 'cunhado', 'cunhada'), en: g3(sex, 'brother-in-law', 'sister-in-law', 'sibling-in-law') };
  if (gs === 0 && gb === 1) return { pt: g3(sex, 'enteado', 'enteada'), en: g3(sex, 'stepson', 'stepdaughter', 'stepchild') };
  return AFFINITY;
}

/** b is the spouse of a's blood relative r; g is (a→lca, r→lca). */
function inLawViaRelative(g: [number, number], sex: Sex): { pt: string; en: string } {
  const [ga, gr] = g;
  if (ga === 0 && gr === 1) return { pt: g3(sex, 'genro', 'nora'), en: g3(sex, 'son-in-law', 'daughter-in-law', 'child-in-law') };
  if (ga === 1 && gr === 1) return { pt: g3(sex, 'cunhado', 'cunhada'), en: g3(sex, 'brother-in-law', 'sister-in-law', 'sibling-in-law') };
  if (ga === 1 && gr === 0) return { pt: g3(sex, 'padrasto', 'madrasta'), en: g3(sex, 'stepfather', 'stepmother', 'step-parent') };
  return AFFINITY;
}
