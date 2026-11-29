import { describe, expect, it } from 'vitest';
import { fanTree } from '../test/vizFixtures';
import {
  DEFAULT_LAYOUT,
  ahnentafel,
  ancestorIds,
  charsFit,
  fanNumbers,
  fanRadius,
  fatherOf,
  fitName,
  generationOf,
  labelFor,
  motherOf,
  segmentFor,
  segmentPath,
} from './fan';

describe('Ahnentafel numbering', () => {
  it('maps numbers to generations', () => {
    expect([1, 2, 3, 4, 7, 8, 15, 16, 31, 32, 63].map(generationOf)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    expect(() => generationOf(0)).toThrow();
  });

  it('gives fathers even and mothers odd numbers', () => {
    expect(fatherOf(1)).toBe(2);
    expect(motherOf(1)).toBe(3);
    expect(fatherOf(3)).toBe(6);
    expect(motherOf(6)).toBe(13);
  });

  it('lists every slot of a fan', () => {
    expect(fanNumbers(3)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(fanNumbers(6)).toHaveLength(63);
  });
});

describe('segment geometry', () => {
  it('puts the root in a half disc at the centre', () => {
    const s = segmentFor(1);
    expect(s).toMatchObject({ generation: 0, index: 0, inner: 0, outer: DEFAULT_LAYOUT.rootRadius });
    expect(s.start).toBeCloseTo(Math.PI);
    expect(s.end).toBeCloseTo(0);
  });

  it('splits each ring evenly, paternal side on the left', () => {
    const father = segmentFor(2);
    const mother = segmentFor(3);
    expect(father.start).toBeCloseTo(Math.PI);
    expect(father.end).toBeCloseTo(Math.PI / 2);
    expect(mother.start).toBeCloseTo(Math.PI / 2);
    expect(mother.end).toBeCloseTo(0);
    expect(father.inner).toBe(DEFAULT_LAYOUT.rootRadius);
    expect(father.outer).toBe(DEFAULT_LAYOUT.rootRadius + DEFAULT_LAYOUT.ringWidth);
  });

  it('places generation 5 in 32 slices of the outer ring', () => {
    const s = segmentFor(47); // 47 − 32 = index 15
    expect(s.generation).toBe(5);
    expect(s.index).toBe(15);
    expect(s.start - s.end).toBeCloseTo(Math.PI / 32);
    expect(s.start).toBeCloseTo(Math.PI - (15 * Math.PI) / 32);
    expect(s.outer).toBe(fanRadius(6));
  });

  it('draws closed paths that start on the inner arc', () => {
    expect(segmentPath(segmentFor(1), 100, 100)).toBe('M100 100L10 100A90 90 0 0 1 190 100Z');
    const p = segmentPath(segmentFor(2), 200, 200);
    expect(p.startsWith('M110 200L28 200A172 172 0 0 1 ')).toBe(true);
    expect(p.endsWith('Z')).toBe(true);
  });

  it('keeps outer labels upright on both halves', () => {
    const left = labelFor(segmentFor(8), 0, 0); // generation 3, left of centre
    const right = labelFor(segmentFor(15), 0, 0);
    expect(left.along).toBe('radius');
    expect(Math.abs(left.rotate)).toBeLessThanOrEqual(90);
    expect(Math.abs(right.rotate)).toBeLessThanOrEqual(90);
    expect(labelFor(segmentFor(2), 0, 0).along).toBe('arc');
  });
});

describe('name fitting', () => {
  it('shortens names in steps', () => {
    expect(fitName('Maria  da Graça Pinhão', 40)).toBe('Maria da Graça Pinhão');
    expect(fitName('Maria da Graça Pinhão', 13)).toBe('Maria Pinhão');
    expect(fitName('Maria da Graça Pinhão', 9)).toBe('M. Pinhão');
    expect(fitName('Maria da Graça Pinhão', 5)).toBe('Mari…');
    expect(fitName('Ana', 0)).toBe('');
  });

  it('estimates characters from room and font size', () => {
    expect(charsFit(112, 10)).toBe(20);
    expect(charsFit(-5, 10)).toBe(0);
  });
});

describe('ahnentafel()', () => {
  it('numbers ancestors and sorts parents by sex', () => {
    const m = ahnentafel(fanTree, 'p-root', 4);
    expect(m.get(1)?.id).toBe('p-root');
    expect(m.get(2)?.id).toBe('p-dad');
    expect(m.get(3)?.id).toBe('p-mum');
    expect(m.get(4)?.id).toBe('p-gf');
    expect(m.get(5)?.id).toBe('p-gm');
    expect(m.has(6)).toBe(false);
    expect(m.get(7)?.id).toBe('p-mgm');
    expect([...m.values()].map((p) => p.id)).not.toContain('p-spouse');
  });

  it('stops at the requested number of rings', () => {
    expect([...ahnentafel(fanTree, 'p-root', 2).keys()].sort()).toEqual([1, 2, 3]);
  });

  it('returns nothing for an unknown root', () => {
    expect(ahnentafel(fanTree, 'p-none', 4).size).toBe(0);
  });
});

describe('ancestorIds()', () => {
  it('follows parent links only, not partners', () => {
    expect([...ancestorIds(fanTree, 'p-root')].sort()).toEqual(['p-dad', 'p-gf', 'p-gm', 'p-mgm', 'p-mum', 'p-root']);
  });
});
