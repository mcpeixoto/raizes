import { beforeAll, describe, expect, it } from 'vitest';
import { openDb } from './db.js';
import { relationship } from './kinship.js';
import { Repo } from './repo.js';
import type { Sex } from './types.js';

// An invented five-generation family. Names are fictional.
function buildFamily() {
  const repo = new Repo(openDb(':memory:'), 'test');
  const p = (given_names: string, sex: Sex, birth_date?: string) =>
    repo.createPerson({ given_names, surname: 'Ventura', sex, birth_date: birth_date ?? null }).id;
  const couple = (a: string, b: string, ...children: string[]) => {
    repo.addRelationship(a, b, 'partner');
    for (const c of children) {
      repo.addRelationship(c, a, 'parent');
      repo.addRelationship(c, b, 'parent');
    }
  };

  // generation 1
  const g1m = p('Bento', 'M', '1850');
  const g1f = p('Custódia', 'F', '1852');
  // generation 2
  const g2a = p('Amadeu', 'M', '1875');
  const g2b = p('Rosalina', 'F', '1878');
  const w2 = p('Felismina', 'F', '1877');
  const h2 = p('Ezequiel', 'M', '1876');
  couple(g1m, g1f, g2a, g2b);
  // generation 3
  const g3a = p('Aurélio', 'M', '1900');
  const g3b = p('Benvinda', 'F', '1903');
  const g3c = p('Celestino', 'M', '1905');
  couple(g2a, w2, g3a, g3b, g3c);
  const c3 = p('Doroteia', 'F', '1902');
  couple(g2b, h2, c3);
  const w3 = p('Ermelinda', 'F', '1902');
  const x3 = p('Leonor', 'F', '1904');
  const h3 = p('Gaspar', 'M', '1901');
  const h3b = p('Olegário', 'M', '1900');
  // generation 4
  const me = p('Tomé', 'M', '1930');
  const sis = p('Isaura', 'F', '1932');
  couple(g3a, w3, me, sis);
  const halfSis = p('Judite', 'F', '1940');
  couple(g3a, x3, halfSis);
  const cousin = p('Valdemar', 'M', '1931');
  couple(g3b, h3, cousin);
  const second = p('Zulmira', 'F', '1933');
  couple(c3, h3b, second);
  const wife = p('Glória', 'F', '1932');
  const wifeMother = p('Henriqueta', 'F', '1905');
  repo.addRelationship(wife, wifeMother, 'parent');
  repo.addRelationship(me, wife, 'partner');
  const sisHusband = p('Silvério', 'M', '1930');
  // generation 5
  const son = p('Rui', 'M', '1960');
  const daughter = p('Teresa', 'F', '1962');
  couple(me, wife, son, daughter);
  const sonInLaw = p('Duarte', 'M', '1960');
  repo.addRelationship(daughter, sonInLaw, 'partner');
  const nephew = p('Xavier', 'M', '1958');
  couple(sis, sisHusband, nephew);
  const cousinSon = p('Abílio', 'M', '1959');
  repo.addRelationship(cousinSon, cousin, 'parent');
  const stranger = p('Quitéria', 'F', '1950');

  return {
    repo, g1m, g1f, g2a, g2b, w2, g3a, g3b, g3c, w3, me, sis, halfSis, cousin, second, wife, wifeMother,
    sisHusband, son, daughter, sonInLaw, nephew, cousinSon, stranger,
  };
}

describe('relationship', () => {
  let f: ReturnType<typeof buildFamily>;
  beforeAll(() => {
    f = buildFamily();
  });
  const label = (a: string, b: string) => relationship(f.repo, a, b).label_pt;

  it('direct ancestors, gendered by b', () => {
    expect(label(f.me, f.g3a)).toBe('pai');
    expect(label(f.me, f.w3)).toBe('mãe');
    expect(label(f.me, f.w2)).toBe('avó');
    expect(label(f.me, f.g1m)).toBe('bisavô');
    expect(label(f.son, f.g1f)).toBe('trisavó');
    expect(label(f.son, f.g1m)).toBe('trisavô');
  });

  it('descendants', () => {
    expect(label(f.g3a, f.me)).toBe('filho');
    expect(label(f.g1f, f.son)).toBe('trineto');
    expect(label(f.w2, f.daughter)).toBe('bisneta');
  });

  it('siblings and half-siblings', () => {
    expect(label(f.sis, f.me)).toBe('irmão');
    expect(label(f.me, f.halfSis)).toBe('meio-irmã');
    const k = relationship(f.repo, f.me, f.sis);
    expect(k.label_en).toBe('sister');
    expect(k.generations).toEqual([1, 1]);
    expect(k.common_ancestors.sort()).toEqual([f.g3a, f.w3].sort());
    expect(relationship(f.repo, f.me, f.halfSis).label_en).toBe('half-sister');
  });

  it('uncles, great-aunts and nephews', () => {
    expect(label(f.me, f.g3c)).toBe('tio');
    expect(label(f.me, f.g3b)).toBe('tia');
    expect(label(f.me, f.g2b)).toBe('tia-avó');
    expect(relationship(f.repo, f.me, f.g2b).label_en).toBe('great-aunt');
    expect(label(f.me, f.nephew)).toBe('sobrinho');
    expect(label(f.g3c, f.son)).toBe('sobrinho-neto');
  });

  it('cousins with degree and removal', () => {
    expect(label(f.me, f.cousin)).toBe('primo direito');
    expect(label(f.me, f.second)).toBe('prima em segundo grau');
    expect(relationship(f.repo, f.me, f.second).label_en).toBe('second cousin');
    const k = relationship(f.repo, f.me, f.cousinSon);
    expect(k.label_pt).toBe('primo direito, uma vez removido');
    expect(k.label_en).toBe('first cousin once removed');
    expect(k.generations).toEqual([2, 3]);
    expect(label(f.son, f.second)).toBe('prima em segundo grau, uma vez removida');
  });

  it('returns a path from a to b through the common ancestor', () => {
    const k = relationship(f.repo, f.me, f.cousin);
    expect(k.kind).toBe('blood');
    expect(k.path[0]).toBe(f.me);
    expect(k.path.at(-1)).toBe(f.cousin);
    expect(k.path).toHaveLength(5);
    expect([f.g2a, f.w2]).toContain(k.path[2]);
  });

  it('spouses and in-laws', () => {
    const s = relationship(f.repo, f.me, f.wife);
    expect(s.kind).toBe('spouse');
    expect(s.label_pt).toBe('mulher');
    expect(label(f.wife, f.me)).toBe('marido');
    expect(label(f.me, f.sisHusband)).toBe('cunhado');
    expect(label(f.sisHusband, f.me)).toBe('cunhado');
    expect(label(f.me, f.wifeMother)).toBe('sogra');
    expect(label(f.me, f.sonInLaw)).toBe('genro');
    expect(label(f.wife, f.sonInLaw)).toBe('genro');
    expect(relationship(f.repo, f.me, f.sonInLaw).kind).toBe('in-law');
    expect(relationship(f.repo, f.me, f.sonInLaw).label_en).toBe('son-in-law');
    expect(label(f.me, f.cousinSon)).not.toBe('parente por afinidade');
  });

  it('self and none', () => {
    const self = relationship(f.repo, f.me, f.me);
    expect(self.kind).toBe('self');
    expect(self.label_en).toBe('self');
    const none = relationship(f.repo, f.me, f.stranger);
    expect(none.kind).toBe('none');
    expect(none.path).toEqual([]);
    expect(none.generations).toBeNull();
  });

  it('accepts a raw Db and ignores soft-deleted people', () => {
    expect(relationship(f.repo.db, f.me, f.g3a).label_pt).toBe('pai');
    const r = new Repo(openDb(':memory:'));
    const a = r.createPerson({ given_names: 'Ana', sex: 'F' }).id;
    const b = r.createPerson({ given_names: 'Bia', sex: 'F' }).id;
    r.addRelationship(b, a, 'parent');
    expect(relationship(r, b, a).label_pt).toBe('mãe');
    r.deletePerson(a);
    expect(relationship(r, b, a).kind).toBe('none');
  });

  it('labels distant ancestors with ordinals', () => {
    const r = new Repo(openDb(':memory:'));
    let child = r.createPerson({ given_names: 'Zero', sex: 'M' }).id;
    const start = child;
    for (let i = 0; i < 7; i++) {
      const parent = r.createPerson({ given_names: `G${i}`, sex: 'F' }).id;
      r.addRelationship(child, parent, 'parent');
      child = parent;
    }
    expect(relationship(r, start, child).label_pt).toBe('6.º avó');
    expect(relationship(r, child, start).label_pt).toBe('6.º neto');
  });
});
