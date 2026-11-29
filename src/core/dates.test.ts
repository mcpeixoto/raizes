import { describe, expect, it } from 'vitest';
import { parseGedcomDate } from './dates.js';

describe('parseGedcomDate', () => {
  const cases: [string, number | null, number | null, string][] = [
    ['12 MAR 1890', 18900312, 1890, '12 mar 1890'],
    ['MAR 1890', 18900300, 1890, 'mar 1890'],
    ['1890', 18900000, 1890, '1890'],
    ['ABT 1890', 18900000, 1890, 'c. 1890'],
    ['CAL 1890', 18900000, 1890, 'calc. 1890'],
    ['EST 1890', 18900000, 1890, 'est. 1890'],
    ['BEF 1890', 18900000, 1890, 'antes de 1890'],
    ['AFT 5 JAN 1890', 18900105, 1890, 'depois de 5 jan 1890'],
    ['BET 1880 AND 1885', 18800000, 1880, 'entre 1880 e 1885'],
    ['FROM 1880 TO 1885', 18800000, 1880, 'de 1880 a 1885'],
    ['FROM MAY 1880', 18800500, 1880, 'desde mai 1880'],
    ['TO 1885', 18850000, 1885, 'até 1885'],
    ['INT 1890 (por volta do Natal)', 18900000, 1890, '1890 (por volta do Natal)'],
    ['3 FEV 1901', 19010203, 1901, '3 fev 1901'],
    ['ABR 1902', 19020400, 1902, 'abr 1902'],
    ['20 MAI 1903', 19030520, 1903, '20 mai 1903'],
    ['AGO 1904', 19040800, 1904, 'ago 1904'],
    ['1 SET 1905', 19050901, 1905, '1 set 1905'],
    ['OUT 1906', 19061000, 1906, 'out 1906'],
    ['25 DEZ 1907', 19071225, 1907, '25 dez 1907'],
    ['1890-03-12', 18900312, 1890, '12 mar 1890'],
    ['12/03/1890', 18900312, 1890, '12 mar 1890'],
    ['12 de março de 1890', 18900312, 1890, '12 mar 1890'],
    ['abt 1890', 18900000, 1890, 'c. 1890'],
    ['@#DGREGORIAN@ 4 JUL 1876', 18760704, 1876, '4 jul 1876'],
    ['1750/51', 17500000, 1750, '1750'],
    ['BET MAR 1880 AND DEZ 1885', 18800300, 1880, 'entre mar 1880 e dez 1885'],
  ];
  for (const [input, sort, year, display] of cases) {
    it(`parses ${input}`, () => {
      expect(parseGedcomDate(input)).toEqual({ sort, year, display });
    });
  }

  it('returns null sort for unparseable text and keeps it as display', () => {
    expect(parseGedcomDate('sometime in spring')).toEqual({ sort: null, year: null, display: 'sometime in spring' });
  });
  it('handles a pure phrase', () => {
    expect(parseGedcomDate('(desconhecida)')).toEqual({ sort: null, year: null, display: 'desconhecida' });
  });
  it('rejects impossible days', () => {
    expect(parseGedcomDate('31 FEB 1890').sort).toBeNull();
    expect(parseGedcomDate('29 FEB 1900').sort).toBeNull();
    expect(parseGedcomDate('29 FEB 1904').sort).toBe(19040229);
  });
  it('handles empty and null input', () => {
    expect(parseGedcomDate('')).toEqual({ sort: null, year: null, display: '' });
    expect(parseGedcomDate(null)).toEqual({ sort: null, year: null, display: '' });
  });
  it('orders dates correctly by sort', () => {
    const a = parseGedcomDate('MAR 1890').sort!;
    const b = parseGedcomDate('1 MAR 1890').sort!;
    const c = parseGedcomDate('1890').sort!;
    expect(c).toBeLessThan(a);
    expect(a).toBeLessThan(b);
  });
});
