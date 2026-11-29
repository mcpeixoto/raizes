// GEDCOM-style date parsing -> sortable integer (YYYYMMDD, unknown parts = 00) + pt-PT display.

export interface ParsedDate {
  sort: number | null;
  year: number | null;
  display: string;
}

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
  // Portuguese
  FEV: 2, ABR: 4, MAI: 5, AGO: 8, SET: 9, OUT: 10, DEZ: 12,
};

const PT_MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

interface Simple {
  y: number;
  m: number; // 0 = unknown
  d: number; // 0 = unknown
}

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function monthOf(token: string): number {
  const t = stripAccents(token).toUpperCase().replace(/\.$/, '');
  if (!/^[A-Z]{3,}$/.test(t)) return 0;
  return MONTHS[t.slice(0, 3)] ?? 0;
}

function validDay(y: number, m: number, d: number): boolean {
  if (d === 0) return true;
  if (m === 0) return false;
  const max = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d >= 1 && d <= max;
}

function mk(y: number, m: number, d: number): Simple | null {
  if (!Number.isInteger(y) || y < 1 || y > 9999) return null;
  if (m < 0 || m > 12) return null;
  if (!validDay(y, m, d)) return null;
  return { y, m, d };
}

/** Parses a single date without qualifiers: "12 MAR 1890", "MAR 1890", "1890", "1890-03-12", "12/03/1890". */
function parseSimple(raw: string): Simple | null {
  let s = raw.trim().replace(/^@#D[A-Z ]+@\s*/i, '').replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!s) return null;
  if (/B\.?C\.?E?$/i.test(s)) return null; // BC dates are not sortable as YYYYMMDD

  let m: RegExpMatchArray | null;
  // ISO yyyy-mm-dd / yyyy-mm
  if ((m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/))) {
    return mk(+m[1]!, +m[2]!, m[3] ? +m[3] : 0);
  }
  // dd/mm/yyyy or dd.mm.yyyy or dd-mm-yyyy (day first, as used in Portugal)
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) {
    return mk(+m[3]!, +m[2]!, +m[1]!);
  }
  // mm/yyyy
  if ((m = s.match(/^(\d{1,2})[/.](\d{4})$/))) {
    return mk(+m[2]!, +m[1]!, 0);
  }
  const parts = s.split(' ');
  // Year, possibly dual ("1750/51")
  const yearOf = (t: string): number | null => {
    const ym = t.match(/^(\d{1,4})(?:\/\d{1,2})?$/);
    return ym ? +ym[1]! : null;
  };
  if (parts.length === 1) {
    const y = yearOf(parts[0]!);
    return y === null ? null : mk(y, 0, 0);
  }
  if (parts.length === 2) {
    const mo = monthOf(parts[0]!);
    const y = yearOf(parts[1]!);
    if (mo && y !== null) return mk(y, mo, 0);
    return null;
  }
  if (parts.length === 3) {
    // "12 MAR 1890" or "12 de março de 1890" collapsed below; also "MAR 12 1890"
    let d = /^\d{1,2}$/.test(parts[0]!) ? +parts[0]! : NaN;
    let mo = monthOf(parts[1]!);
    if (Number.isNaN(d)) {
      mo = monthOf(parts[0]!);
      d = /^\d{1,2}$/.test(parts[1]!) ? +parts[1]! : NaN;
    }
    const y = yearOf(parts[2]!);
    if (mo && !Number.isNaN(d) && y !== null) return mk(y, mo, d);
    return null;
  }
  // Portuguese long form: "12 de março de 1890"
  const de = s.match(/^(\d{1,2})\s+de\s+(\S+)\s+de\s+(\d{1,4})$/i);
  if (de) {
    const mo = monthOf(de[2]!);
    if (mo) return mk(+de[3]!, mo, +de[1]!);
  }
  return null;
}

function sortOf(d: Simple): number {
  return d.y * 10000 + d.m * 100 + d.d;
}

function show(d: Simple): string {
  const parts: string[] = [];
  if (d.d) parts.push(String(d.d));
  if (d.m) parts.push(PT_MONTHS[d.m - 1]!);
  parts.push(String(d.y));
  return parts.join(' ');
}

/**
 * Parses a GEDCOM date phrase. Handles exact dates, ABT/CAL/EST, BEF/AFT, BET..AND, FROM..TO,
 * INT with a phrase, English and Portuguese month abbreviations, ISO and dd/mm/yyyy.
 * `sort` is YYYYMMDD of the earliest bound (null if unparseable); `display` is pt-PT text,
 * or the original text when nothing could be parsed.
 */
export function parseGedcomDate(input: string | null | undefined): ParsedDate {
  const original = (input ?? '').trim();
  if (!original) return { sort: null, year: null, display: '' };
  let s = original.replace(/^@#D[A-Z ]+@\s*/i, '').trim();
  const fail: ParsedDate = { sort: null, year: null, display: original };

  // Pure phrase "(text)"
  if (/^\(.*\)$/.test(s)) return { sort: null, year: null, display: s.slice(1, -1).trim() };

  let phrase = '';
  const ph = s.match(/^(.*?)\s*\((.*)\)\s*$/);
  if (ph) {
    s = ph[1]!.trim();
    phrase = ph[2]!.trim();
  }

  const upper = stripAccents(s).toUpperCase();
  const out = (d: Simple, prefix: string, extra?: Simple, joiner?: string): ParsedDate => {
    let display = prefix + show(d);
    if (extra && joiner) display += joiner + show(extra);
    if (phrase) display += ` (${phrase})`;
    return { sort: sortOf(d), year: d.y, display };
  };

  let m: RegExpMatchArray | null;
  if ((m = upper.match(/^(?:BET|ENTRE)\.?\s+(.+?)\s+(?:AND|E)\s+(.+)$/))) {
    const a = parseSimple(m[1]!);
    const b = parseSimple(m[2]!);
    if (a && b) return out(a, 'entre ', b, ' e ');
    if (a) return out(a, 'depois de ');
    if (b) return out(b, 'antes de ');
    return fail;
  }
  if ((m = upper.match(/^(?:FROM|DE)\s+(.+?)(?:\s+(?:TO|A)\s+(.+))?$/))) {
    const a = parseSimple(m[1]!);
    const b = m[2] ? parseSimple(m[2]) : null;
    if (a && b) return out(a, 'de ', b, ' a ');
    if (a && !m[2]) return out(a, 'desde ');
    if (a) return out(a, 'de ');
    return fail;
  }
  if ((m = upper.match(/^TO\s+(.+)$/))) {
    const b = parseSimple(m[1]!);
    return b ? out(b, 'até ') : fail;
  }
  if ((m = upper.match(/^(ABT|ABOUT|CAL|CA|C|EST|CIRCA|CERCA DE|INT)\.?\s+(.+)$/))) {
    const a = parseSimple(m[2]!);
    if (!a) return fail;
    const q = m[1]!;
    if (q === 'INT') return out(a, '');
    if (q === 'CAL') return out(a, 'calc. ');
    if (q === 'EST') return out(a, 'est. ');
    return out(a, 'c. ');
  }
  if ((m = upper.match(/^(BEF|BEFORE|ANTES DE|AFT|AFTER|DEPOIS DE)\.?\s+(.+)$/))) {
    const a = parseSimple(m[2]!);
    if (!a) return fail;
    return out(a, m[1]!.startsWith('B') || m[1]!.startsWith('ANTES') ? 'antes de ' : 'depois de ');
  }
  const a = parseSimple(s);
  return a ? out(a, '') : fail;
}

/** Convenience: sortable int or null. */
export function dateSort(s: string | null | undefined): number | null {
  return parseGedcomDate(s).sort;
}

/** Convenience: year or null. */
export function dateYear(s: string | null | undefined): number | null {
  return parseGedcomDate(s).year;
}
