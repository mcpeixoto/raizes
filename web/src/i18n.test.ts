import { describe, expect, it, beforeEach, vi } from 'vitest';
import { loadLang, saveLang, translate } from './i18n';

describe('i18n', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to pt-PT', () => {
    expect(loadLang()).toBe('pt');
    expect(translate('pt', 'nav.settings')).toBe('Definições');
  });

  it('translates to English and interpolates', () => {
    expect(translate('en', 'nav.settings')).toBe('Settings');
    expect(translate('en', 'kinship.result', { a: 'A', b: 'B', label: 'cousin' })).toBe('B is the cousin of A.');
  });

  it('falls back to pt-PT, then to the key', () => {
    expect(translate('en', 'app.name')).toBe('Raízes');
    expect(translate('en', 'no.such.key')).toBe('no.such.key');
  });

  it('persists the language choice', () => {
    saveLang('en');
    expect(loadLang()).toBe('en');
  });

  it('survives blocked storage', () => {
    const spy = vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      expect(() => saveLang('en')).not.toThrow();
      expect(loadLang()).toBe('pt');
    } finally {
      spy.mockRestore();
      set.mockRestore();
    }
  });
});
