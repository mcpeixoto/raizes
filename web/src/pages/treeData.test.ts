import { describe, expect, it } from 'vitest';
import { toChartData } from './treeData';
import { summary } from '../test/fixtures';

describe('toChartData', () => {
  it('maps families to parents/spouses/children, puts root first and drops unknown ids', () => {
    const data = toChartData({
      root_id: 'c',
      people: [summary('a', 'Avô Teste', 'M', 1900), summary('b', 'Avó Teste', 'F'), summary('c', 'Neta Teste', 'U', 1950)],
      families: [
        { id: 'f1', partner1_id: 'a', partner2_id: 'b', children: ['c', 'fora-da-janela'] },
        { id: 'f2', partner1_id: 'c', partner2_id: 'ausente', children: [] },
      ],
    });
    expect(data.map((d) => d.id)).toEqual(['c', 'a', 'b']);
    const [c, a, b] = data;
    expect(c.rels).toEqual({ parents: ['a', 'b'], spouses: [], children: [] });
    expect(a.rels).toEqual({ parents: [], spouses: ['b'], children: ['c'] });
    expect(b.rels.spouses).toEqual(['a']);
    expect(a.data.years).toBe('1900–');
    expect(c.data.sex).toBe('U');
  });
});
