import { describe, expect, it } from 'vitest';
import { categorize, categoryOrder, emojiFor, SUGGEST_WORDS } from '../../src/lib/categories';

const cat = (n: string) => categorize(n).id;

describe('Warengruppen', () => {
  it('ordnet typische Artikel richtig zu', () => {
    expect(cat('Milch')).toBe('milch');
    expect(cat('Vollmilch')).toBe('milch');
    expect(cat('Hafermilch')).toBe('milch');
    expect(cat('Bananen')).toBe('obst');
    expect(cat('Äpfel')).toBe('obst');
    expect(cat('Hackfleisch')).toBe('fleisch');
    expect(cat('Klopapier')).toBe('haushalt');
    expect(cat('Kaffee')).toBe('kaffee');
    expect(cat('Eier')).toBe('kuehl');
    expect(cat('Bio Eier')).toBe('kuehl');
    expect(cat('Erdnussbutter')).toBe('fruehstueck');
    expect(cat('Brötchen')).toBe('brot');
    expect(cat('Spülmaschinentabs')).toBe('haushalt');
    expect(cat('Tiefkühlpizza')).toBe('tk');
    expect(cat('Zahnpasta')).toBe('drogerie');
  });
  it('Unbekanntes landet bei Sonstiges', () => {
    expect(cat('Geschenkpapier XY')).toBe('sonst');
  });
  it('Supermarkt-Reihenfolge: Obst vor Milch vor Haushalt', () => {
    expect(categoryOrder('obst')).toBeLessThan(categoryOrder('milch'));
    expect(categoryOrder('milch')).toBeLessThan(categoryOrder('haushalt'));
  });
  it('keine doppelten Vorschläge, fast alle haben eine Warengruppe', () => {
    expect(new Set(SUGGEST_WORDS).size).toBe(SUGGEST_WORDS.length);
    const unbekannt = SUGGEST_WORDS.filter((w) => cat(w) === 'sonst');
    expect(unbekannt).toEqual([]);
  });
});

describe('Bilder je Artikel', () => {
  it('passende Bilder statt nur Warengruppe', () => {
    expect(emojiFor('Milch')).toBe('🥛');
    expect(emojiFor('Butter')).toBe('🧈');
    expect(emojiFor('Bananen')).toBe('🍌');
    expect(emojiFor('Äpfel')).toBe('🍎');
    expect(emojiFor('Bio Eier')).toBe('🥚');
    expect(emojiFor('Basmatireis')).toBe('🍚');
    expect(emojiFor('Vanilleeis')).toBe('🍦');
    expect(emojiFor('Mineralwasser')).toBe('💧');
    expect(emojiFor('Erdnussbutter')).toBe('🥜');
    expect(emojiFor('Spülmittel')).toBe('🧻');
  });
});
