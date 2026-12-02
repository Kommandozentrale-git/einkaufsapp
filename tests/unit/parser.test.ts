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

describe('gesprochen ohne Kommas', () => {
  const p = (t: string) => parseShoppingText(t).map((i) => `${i.qty} ${i.unit} ${i.name}`);
  it('trennt bekannte Artikel und Mengen', () => {
    expect(p('Wir brauchen Milch Brot und Eier')).toEqual(['1 Stk Milch', '1 Stk Brot', '1 Stk Eier']);
    expect(p('Milch drei Paprika zwei Liter Wasser')).toEqual(['1 Stk Milch', '3 Stk Paprika', '2 l Wasser']);
    expect(p('zwei Gurken drei Tomaten')).toEqual(['2 Stk Gurken', '3 Stk Tomaten']);
  });
  it('lässt zusammengehörige Namen zusammen', () => {
    expect(p('Bio Eier und passierte Tomaten')).toEqual(['1 Stk Bio Eier', '1 Stk Passierte Tomaten']);
    expect(p('Kaffee Pads')).toEqual(['1 Stk Kaffee Pads']);
    expect(p('Eier 10 Stück')).toEqual(['10 Stk Eier']);
    expect(p('Tomaten 500 g')).toEqual(['500 g Tomaten']);
  });
  it('Kommazahlen, Füllwörter am Ende, ein paar', () => {
    expect(p('1,5 Liter Cola')).toEqual(['1.5 l Cola']);
    expect(p('drei Becher Joghurt bitte')).toEqual(['3 Becher Joghurt']);
    expect(p('ein paar Bananen')).toEqual(['1 Stk Bananen']);
  });
});
