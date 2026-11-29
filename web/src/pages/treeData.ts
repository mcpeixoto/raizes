import type { TreeData } from '../api/types';
import { initials } from '../format';

/** The record shape family-chart expects (its `Datum`). */
export interface ChartDatum {
  id: string;
  data: { gender: 'M' | 'F'; name: string; years: string; avatar: string; sex: string };
  rels: { parents: string[]; spouses: string[]; children: string[] };
}

/**
 * Turns the API's {people, families} into family-chart records. References to people outside
 * the fetched window are dropped: family-chart fails on ids it cannot find.
 */
export function toChartData(tree: TreeData): ChartDatum[] {
  const ids = new Set(tree.people.map((p) => p.id));
  const out = new Map<string, ChartDatum>();
  for (const p of tree.people) {
    const years = p.birth_year || p.death_year ? `${p.birth_year ?? '?'}–${p.death_year ?? ''}` : '';
    out.set(p.id, {
      id: p.id,
      // family-chart only knows M/F; unknown sex is drawn with the neutral style via `sex`.
      data: { gender: p.sex === 'F' ? 'F' : 'M', name: p.display_name, years, avatar: p.photo_url ?? '', sex: p.sex },
      rels: { parents: [], spouses: [], children: [] },
    });
  }
  const add = (list: string[], id: string) => {
    if (ids.has(id) && !list.includes(id)) list.push(id);
  };
  for (const f of tree.families) {
    const partners = [f.partner1_id, f.partner2_id].filter((x): x is string => !!x && ids.has(x));
    if (partners.length === 2) {
      add(out.get(partners[0])!.rels.spouses, partners[1]);
      add(out.get(partners[1])!.rels.spouses, partners[0]);
    }
    for (const c of f.children) {
      const child = out.get(c);
      if (!child) continue;
      for (const pid of partners) {
        add(child.rels.parents, pid);
        add(out.get(pid)!.rels.children, c);
      }
    }
  }
  // Put the root first: family-chart treats the first record as the main person.
  const list = [...out.values()];
  const i = list.findIndex((d) => d.id === tree.root_id);
  if (i > 0) list.unshift(...list.splice(i, 1));
  return list;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c]);
}

/**
 * Inner HTML of one tree card: photo thumbnail or initials, name, life years, and a "me" marker
 * for the tree's home person. family-chart inserts it as HTML, so every value is escaped.
 */
export function cardInnerHtml(d: ChartDatum, opts: { homeId?: string | null; meLabel?: string } = {}): string {
  const { name, years, avatar, sex } = d.data;
  const tint = sex === 'F' || sex === 'M' ? sex : 'U';
  const pic = avatar
    ? `<img class="tcard-photo" src="${esc(avatar)}" alt="" loading="lazy">`
    : `<span class="tcard-initials avatar-${tint}" aria-hidden="true">${esc(initials(name))}</span>`;
  const me = opts.homeId && opts.homeId === d.id ? `<span class="tcard-me">${esc(opts.meLabel ?? 'eu')}</span>` : '';
  return (
    `<div class="tcard tcard-${tint}" title="${esc(name)}">${pic}` +
    `<span class="tcard-text"><span class="tcard-name">${esc(name)}</span>` +
    (years ? `<span class="tcard-years">${esc(years)}</span>` : '') +
    `${me}</span></div>`
  );
}
