import type { TreeData } from '../api/types';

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
