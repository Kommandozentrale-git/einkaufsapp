import { describe, expect, it } from 'vitest';
import { parseShoppingText, parsePhrase, splitPhrases } from '../../src/lib/parser';

describe('Spracheingabe zerlegen', () => {
  it('trennt an Komma und "und"', () => {
    expect(splitPhrases('Milch, Eier und Brot')).toEqual(['Milch', 'Eier', 'Brot']);
  });
  it('erkennt Mengen mit Einheit', () => {
    expect(parsePhrase('zwei Liter Milch')).toEqual({ name: 'Milch', qty: 2, unit: 'l' });
    expect(parsePhrase('500g Hackfleisch')).toEqual({ name: 'Hackfleisch', qty: 500, unit: 'g' });
    expect(parsePhrase('ein Kilo Äpfel')).toEqual({ name: 'Äpfel', qty: 1, unit: 'kg' });
    expect(parsePhrase('3 Packungen Butter')).toEqual({ name: 'Butter', qty: 3, unit: 'Pck' });
    expect(parsePhrase('ein halbes Kilo Tomaten')).toEqual({ name: 'Tomaten', qty: 0.5, unit: 'kg' });
    expect(parsePhrase('6 Flaschen Wasser')).toEqual({ name: 'Wasser', qty: 6, unit: 'Fl' });
    expect(parsePhrase('1,5 kg Kartoffeln')).toEqual({ name: 'Kartoffeln', qty: 1.5, unit: 'kg' });
    expect(parsePhrase('2x Joghurt')).toEqual({ name: 'Joghurt', qty: 2, unit: 'Stk' });
  });
  it('erkennt Menge am Ende', () => {
    expect(parsePhrase('Eier 10 Stück')).toEqual({ name: 'Eier', qty: 10, unit: 'Stk' });
    expect(parsePhrase('Bananen 6')).toEqual({ name: 'Bananen', qty: 6, unit: 'Stk' });
  });
  it('setzt ohne Menge 1 Stück', () => {
    expect(parsePhrase('Brot')).toEqual({ name: 'Brot', qty: 1, unit: 'Stk' });
    expect(parsePhrase('eine Gurke')).toEqual({ name: 'Gurke', qty: 1, unit: 'Stk' });
  });
  it('entfernt Füllwörter und schreibt groß', () => {
    expect(parseShoppingText('wir brauchen noch zwei Liter milch und bitte eine Packung kaffee')).toEqual([
      { name: 'Milch', qty: 2, unit: 'l' },
      { name: 'Kaffee', qty: 1, unit: 'Pck' },
    ]);
  });
  it('wandelt 1000 g in 1 kg', () => {
    expect(parsePhrase('1000 Gramm Mehl')).toEqual({ name: 'Mehl', qty: 1, unit: 'kg' });
  });
  it('ignoriert leere Teile', () => {
    expect(parseShoppingText(', und ,')).toEqual([]);
    expect(parseShoppingText('Milch. Brot!')).toHaveLength(2);
  });
});
