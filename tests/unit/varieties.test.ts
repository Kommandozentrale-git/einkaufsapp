import { describe, expect, it } from 'vitest';
import { defaultPack, varietiesFor } from '../../src/lib/varieties';
import { pickWord } from '../../src/ui/varieties';

describe('Sorten- und Markenvorschläge', () => {
  it('kennt gängige Artikel auch in Ein- und Mehrzahl', () => {
    expect(varietiesFor('Toast')?.sorts).toContain('Sandwichtoast');
    expect(varietiesFor('Wasser')?.sorts).toEqual(['still', 'medium', 'spritzig (classic)']);
    expect(varietiesFor('Wasser')?.brands).toContain('Gerolsteiner');
    expect(varietiesFor('Käse')).not.toBeNull();
    expect(varietiesFor('Kartoffel')).not.toBeNull();
    expect(varietiesFor('Tomate')).not.toBeNull();
    expect(varietiesFor('Äpfel')).not.toBeNull();
    expect(varietiesFor('Eis')?.sorts).toContain('Vanille');
  });
  it('schlägt nichts vor, wenn es schon genau ist oder unbekannt', () => {
    expect(varietiesFor('Bio Eier')).toBeNull();
    expect(varietiesFor('Gouda jung')).toBeNull();
    expect(varietiesFor('Backpapier')).toBeNull();
  });
  it('Eier ohne Menge werden eine ganze Packung, mit Menge bleibt sie', () => {
    expect(defaultPack('Eier', 1, 'Stk')).toEqual({ qty: 10, unit: 'Stk' });
    expect(defaultPack('Eier', 6, 'Stk')).toBeNull();
    expect(defaultPack('Wasser', 1, 'Stk')).toBeNull(); // Kasten nur als Vorschlag
  });
  it('Sorte und Marke kombinierbar, innerhalb einer Gruppe wird ersetzt', () => {
    const v = varietiesFor('Wasser')!;
    let n = pickWord('', v, 'still');
    n = pickWord(n, v, 'Gerolsteiner');
    expect(n).toBe('still, Gerolsteiner');
    n = pickWord(n, v, 'medium');
    expect(n).toBe('Gerolsteiner, medium');
    n = pickWord(n, v, 'medium');
    expect(n).toBe('Gerolsteiner');
  });
});

import { generalTerm, offersForFavorite } from '../../src/lib/products';
describe('Favoriten: passende Angebote', () => {
  const o = (id: string, title: string, chain: string, price: number, brand?: string) => ({ id, title, brand, chain, price, place: 'Hofheim', store: `${chain} Hofheim` });
  const offers = [o('1', 'Pasta Rey Original italienische Teigwaren', 'Netto', 0.79), o('2', 'Milram Müritzer Original', 'Rewe', 0.99), o('3', 'Lätta Original', 'Netto', 1.29), o('4', 'Coca-Cola Original Taste', 'Aldi Süd', 1.29), o('5', 'Pepsi Cola', 'Lidl', 0.99)];
  it('„Original“ zählt nicht, Coca-Cola sucht Cola', () => {
    expect(generalTerm('Coca-Cola Original', 'Coca-Cola Company')).toBe('Cola');
    const found = offersForFavorite({ name: 'Coca-Cola Original', brand: 'Coca-Cola Company' }, offers);
    expect(found.map((f) => f.offer.id)).toEqual(['4', '5']);
    expect(found[0].exact).toBe(true);
  });
  it('nur diese Marke', () => {
    const found = offersForFavorite({ name: 'Coca-Cola Original', brand: 'Coca-Cola Company', onlyBrand: true }, offers);
    expect(found.map((f) => f.offer.id)).toEqual(['4']);
  });
});
