import { describe, expect, it } from 'vitest';
import { bonCategory, expandBon, monthSummary, localMonth } from '../../src/lib/bons';
import { whereHint } from '../../src/lib/where';
import type { FavoriteDoc } from '../../src/lib/backend';

describe('Kassenbon: Warengruppen', () => {
  it('erkennt typische Bon-Abkürzungen', () => {
    expect(bonCategory('Hackfl. Gem. 500g')).toBe('fleisch');
    expect(bonCategory('Milsani H-Milch 3,5% 1l')).toBe('milch');
    expect(bonCategory('Milka Alpenmilch Schok')).toBe('suess');
    expect(bonCategory('Bananen')).toBe('obst');
    expect(bonCategory('Coca-Cola 1,5l')).toBe('getraenke');
    expect(expandBon('KART. FESTK. 2,5KG')).toContain('kartoffeln');
  });
  it('eure Berichtigung gewinnt', () => {
    expect(bonCategory('Kinder Riegel', { kinder_riegel: 'kuehl' })).toBe('kuehl');
  });
  it('rechnet den Monat je Warengruppe und gesamt', () => {
    const s = monthSummary({
      a: { at: 1, store: 'Lidl', total: 7.58, lines: [{ n: 'Hackfleisch', p: 4.59, c: 'fleisch' }, { n: 'Milka', p: 1.29, c: 'suess' }, { n: 'Chips', p: 1.7, c: 'suess' }] },
      b: { at: 2, store: 'Netto', total: 2.5, lines: [{ n: 'Bratwurst', p: 2.5, c: 'fleisch' }] },
    });
    expect(s.total).toBe(10.08);
    expect(s.n).toBe(2);
    expect(s.byCat.map((g) => [g.c, g.sum])).toEqual([['fleisch', 7.09], ['suess', 2.99]]);
  });
  it('Monat in Ortszeit', () => {
    expect(localMonth(new Date(2026, 11, 31, 23, 30).getTime())).toBe('2026-12');
  });
});

describe('Wo gibt es was?', () => {
  const fav = (p: Partial<FavoriteDoc>): FavoriteDoc => ({ id: 'f', name: 'x', addedBy: '', createdAt: 0, ...p });
  it('Bon vor Produktdatenbank, ehrlich beschriftet', () => {
    const h = { history: {}, bonWhere: { milch: { store: 'Netto', price: 0.99, at: 1 } } };
    expect(whereHint({ name: 'Milch' }, h, [])).toMatchObject({ source: 'bon', store: 'Netto' });
    const db = whereHint({ name: 'Kaffee', note: 'ja! Extra löslicher Kaffee' }, { history: {} }, [fav({ name: 'ja! Extra löslicher Kaffee', stores: ['REWE'] })]);
    expect(db?.source).toBe('datenbank');
    expect(db?.text).toMatch(/ohne Gewähr/);
    expect(whereHint({ name: 'Toast' }, { history: {} }, [])).toBeNull();
  });
});
