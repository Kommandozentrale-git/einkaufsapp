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
