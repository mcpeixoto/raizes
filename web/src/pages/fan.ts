// Geometry and data for the ancestor fan (/leque). Ancestors are numbered Ahnentafel-style:
// the root is 1, the father of n is 2n and the mother 2n + 1. Generation g (root = 0) holds
// numbers 2^g … 2^(g+1) − 1 and is drawn as ring g of a half circle, father's side on the left.
import type { PersonSummary, TreeData } from '../api/types';

export const MIN_GENERATIONS = 3;
export const MAX_GENERATIONS = 6;

/** Generation of an Ahnentafel number: 1 → 0, 2–3 → 1, 4–7 → 2… */
export function generationOf(n: number): number {
  if (!Number.isInteger(n) || n < 1) throw new Error(`invalid Ahnentafel number: ${n}`);
  return Math.floor(Math.log2(n));
}

export const fatherOf = (n: number) => 2 * n;
export const motherOf = (n: number) => 2 * n + 1;

export interface FanLayout {
  /** Radius of the root's half disc. */
  rootRadius: number;
  /** Width of each ancestor ring. */
  ringWidth: number;
}

export const DEFAULT_LAYOUT: FanLayout = { rootRadius: 90, ringWidth: 82 };

export interface Segment {
  n: number;
  generation: number;
  /** Position inside its generation, 0 = leftmost (the paternal line). */
  index: number;
  /** Angles in radians, maths convention (0 = right, π = left, counter-clockwise). start > end. */
  start: number;
  end: number;
  inner: number;
  outer: number;
}

/** Where ancestor `n` sits: its ring and its slice of the half circle. */
export function segmentFor(n: number, layout: FanLayout = DEFAULT_LAYOUT): Segment {
  const generation = generationOf(n);
  const count = 2 ** generation;
  const index = n - count;
  const span = Math.PI / count;
  const inner = generation === 0 ? 0 : layout.rootRadius + (generation - 1) * layout.ringWidth;
  const outer = generation === 0 ? layout.rootRadius : inner + layout.ringWidth;
  return { n, generation, index, start: Math.PI - index * span, end: Math.PI - (index + 1) * span, inner, outer };
}

/** Every Ahnentafel number shown by a fan of `generations` rings (root included). */
export function fanNumbers(generations: number): number[] {
  return Array.from({ length: 2 ** generations - 1 }, (_, i) => i + 1);
}

/** Outer radius of a fan with `generations` rings. */
export function fanRadius(generations: number, layout: FanLayout = DEFAULT_LAYOUT): number {
  return layout.rootRadius + (generations - 1) * layout.ringWidth;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Screen point for a polar coordinate around (cx, cy); SVG y grows downwards. */
export function polar(cx: number, cy: number, r: number, a: number): [number, number] {
  return [r2(cx + r * Math.cos(a)), r2(cy - r * Math.sin(a))];
}

/** SVG path of a segment: an annular sector, or the half disc for the root. */
export function segmentPath(s: Segment, cx: number, cy: number): string {
  const [ox1, oy1] = polar(cx, cy, s.outer, s.start);
  const [ox2, oy2] = polar(cx, cy, s.outer, s.end);
  // Sweep flag 1 = clockwise on screen, which is from `start` (left) towards `end` (right).
  if (s.inner === 0) return `M${cx} ${cy}L${ox1} ${oy1}A${s.outer} ${s.outer} 0 0 1 ${ox2} ${oy2}Z`;
  const [ix1, iy1] = polar(cx, cy, s.inner, s.start);
  const [ix2, iy2] = polar(cx, cy, s.inner, s.end);
  return `M${ix1} ${iy1}L${ox1} ${oy1}A${s.outer} ${s.outer} 0 0 1 ${ox2} ${oy2}L${ix2} ${iy2}A${s.inner} ${s.inner} 0 0 0 ${ix1} ${iy1}Z`;
}

export interface LabelPlacement {
  x: number;
  y: number;
  /** Degrees, SVG convention (clockwise). */
  rotate: number;
  /** Text runs along the ring (inner rings) or across it, along the radius (outer rings). */
  along: 'arc' | 'radius';
  /** Room for the text, in px. */
  length: number;
  fontSize: number;
}

/**
 * Where a segment's label goes. Inner rings have long arcs, so text follows the arc; outer
 * slices are thin, so text runs along the radius, flipped on the left half to stay upright.
 */
export function labelFor(s: Segment, cx: number, cy: number): LabelPlacement {
  const mid = (s.start + s.end) / 2;
  const fontSize = [15, 13, 12, 11, 10, 9][Math.min(s.generation, 5)];
  if (s.generation === 0) return { x: cx, y: cy - s.outer * 0.42, rotate: 0, along: 'arc', length: s.outer * 1.6, fontSize };
  const r = (s.inner + s.outer) / 2;
  const [x, y] = polar(cx, cy, r, mid);
  const deg = (mid * 180) / Math.PI;
  if (s.generation <= 2) {
    return { x, y, rotate: r2(90 - deg), along: 'arc', length: r * (s.start - s.end) - 10, fontSize };
  }
  return { x, y, rotate: r2(deg > 90 ? 180 - deg : -deg), along: 'radius', length: s.outer - s.inner - 10, fontSize };
}

/** Characters that fit in `px` at `fontSize` (average sans glyph ≈ 0.56 em). */
export function charsFit(px: number, fontSize: number): number {
  return Math.max(0, Math.floor(px / (fontSize * 0.56) + 1e-9));
}

/**
 * Shortens a name to `max` characters: full name, then first + last name, then initial + last
 * name, then a hard cut with an ellipsis.
 */
export function fitName(name: string, max: number): string {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (clean.length <= max) return clean;
  const words = clean.split(' ');
  if (words.length > 1) {
    const firstLast = `${words[0]} ${words[words.length - 1]}`;
    if (firstLast.length <= max) return firstLast;
    const initialLast = `${words[0][0]}. ${words[words.length - 1]}`;
    if (initialLast.length <= max) return initialLast;
  }
  if (max <= 1) return max === 1 ? '…' : '';
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Ancestors of `rootId` by Ahnentafel number, up to `generations` rings (root included).
 * Uses the first family that lists the person as a child; a mother stored as partner 1 is
 * moved to the mother's slot by sex.
 */
export function ahnentafel(tree: TreeData, rootId: string, generations: number): Map<number, PersonSummary> {
  const people = new Map(tree.people.map((p) => [p.id, p]));
  const parentsOf = new Map<string, [string | null, string | null]>();
  for (const f of tree.families) {
    for (const c of f.children) {
      if (parentsOf.has(c)) continue;
      let father = f.partner1_id;
      let mother = f.partner2_id;
      const sex = (id: string | null) => (id ? people.get(id)?.sex : undefined);
      if (sex(father) === 'F' || sex(mother) === 'M') [father, mother] = [mother, father];
      parentsOf.set(c, [father, mother]);
    }
  }
  const out = new Map<number, PersonSummary>();
  const root = people.get(rootId);
  if (!root) return out;
  out.set(1, root);
  const limit = 2 ** generations;
  // n doubles at each step, so even a cyclic (bad) tree stops at the last ring.
  const walk = (n: number, id: string) => {
    if (2 * n >= limit) return;
    const [father, mother] = parentsOf.get(id) ?? [null, null];
    for (const [slot, pid] of [[fatherOf(n), father], [motherOf(n), mother]] as const) {
      const p = pid ? people.get(pid) : undefined;
      if (!p) continue;
      out.set(slot, p);
      walk(slot, p.id);
    }
  };
  walk(1, rootId);
  return out;
}

/**
 * Direct ancestors of `rootId` (and the root itself), any depth. The tree endpoint also returns
 * the root's partners, which are not ancestors, so this follows parent links only.
 */
export function ancestorIds(tree: TreeData, rootId: string): Set<string> {
  const parents = new Map<string, string[]>();
  for (const f of tree.families) {
    const ps = [f.partner1_id, f.partner2_id].filter((x): x is string => !!x);
    for (const c of f.children) parents.set(c, [...(parents.get(c) ?? []), ...ps]);
  }
  const out = new Set<string>([rootId]);
  const stack = [rootId];
  while (stack.length) {
    for (const p of parents.get(stack.pop()!) ?? []) {
      if (!out.has(p)) (out.add(p), stack.push(p));
    }
  }
  return out;
}
