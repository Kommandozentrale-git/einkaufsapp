import { describe, expect, it } from 'vitest';
import { recipeFor, scaleIngredients } from '../../src/lib/recipes';
import { dueItems } from '../../src/lib/bought';
import { guessFormat } from '../../src/lib/cards';
import type { Household } from '../../src/lib/backend';

describe('Rezept → Zutaten', () => {
  it('erkennt Gericht mit Personenzahl', () => {
    const h = recipeFor('Lasagne für 6')!;
    expect(h.recipe.id).toBe('lasagne');
    expect(h.persons).toBe(6);
    expect(h.explicit).toBe(true);
  });
  it('„Lasagne“ allein ist nur ein Vorschlag', () => {
    expect(recipeFor('Lasagne')!.explicit).toBe(false);
    expect(recipeFor('Zutaten für Pfannkuchen')!.explicit).toBe(true);
    expect(recipeFor('Chili con Carne für vier Personen')!.persons).toBe(4);
  });
  it('keine Rezepte bei normalen Listen', () => {
    expect(recipeFor('Milch, Lasagne')).toBeNull();
    expect(recipeFor('Milch')).toBeNull();
    expect(recipeFor('Lasagne und Brot')).toBeNull();
  });
  it('rechnet Mengen um, Packungen bleiben ganz', () => {
    const r = recipeFor('Lasagne')!.recipe;
    const eight = scaleIngredients(r, 8);
    expect(eight.find((i) => i.name === 'Hackfleisch')!.qty).toBe(1000);
    expect(eight.find((i) => i.name === 'Passierte Tomaten')!.qty).toBe(2);
    const two = scaleIngredients(r, 2);
    expect(two.find((i) => i.name === 'Zwiebeln')!.qty).toBe(1);
  });
});

describe('Nachkauf-Erinnerung', () => {
  const DAY = 86400000;
  const now = Date.now();
  const hh = (history: Household['history']) => ({ history } as Household);
  it('schlägt vor, wenn der Rhythmus erreicht ist', () => {
    const d = dueItems(hh({ milch: { name: 'Milch', unit: 'l', qty: 2, n: 5, t: now, lb: now - 7 * DAY, gap: 7, nb: 4 } }), [], now);
    expect(d.map((x) => x.name)).toEqual(['Milch']);
  });
  it('nicht zu früh, nicht wenn schon auf der Liste, nicht nach einem Kauf', () => {
    expect(dueItems(hh({ milch: { name: 'Milch', unit: 'l', qty: 2, n: 5, t: now, lb: now - 2 * DAY, gap: 7, nb: 4 } }), [], now)).toEqual([]);
    expect(dueItems(hh({ milch: { name: 'Milch', unit: 'l', qty: 2, n: 5, t: now, lb: now - 8 * DAY, gap: 7, nb: 4 } }), [{ id: '1', name: 'Milch', qty: 1, unit: 'l', done: false, addedBy: 'u', createdAt: 0 }], now)).toEqual([]);
    expect(dueItems(hh({ milch: { name: 'Milch', unit: 'l', qty: 2, n: 1, t: now, lb: now - 8 * DAY, nb: 1 } }), [], now)).toEqual([]);
  });
});

describe('Kundenkarten', () => {
  it('erkennt EAN-13 an der Prüfziffer, sonst Code 128', () => {
    expect(guessFormat('4006381333931')).toBe('EAN13');
    expect(guessFormat('4006381333932')).toBe('Code128');
    expect(guessFormat('308342123456789')).toBe('Code128');
  });
});

describe('Kundenkarte als Bild', () => {
  it('macht das SVG skalierbar', async () => {
    const { scalable } = await import('../../src/lib/cards');
    const out = scalable('<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "x" "y">\n<svg width="113" height="55" version="1.1"><g/></svg>');
    expect(out.startsWith('<svg')).toBe(true);
    expect(out).toContain('viewBox="0 0 113 55"');
    expect(out).toContain('width="100%"');
  });
});

import { parseShoppingText } from '../../src/lib/parser';
describe('Gesprochen ohne Pausen', () => {
  it('trennt bekannte Artikel, Beiwörter bleiben dran', () => {
    expect(parseShoppingText('Semmelbrösel Pommes Gewürz Kartoffeln').map((i) => i.name)).toEqual(['Semmelbrösel', 'Pommes Gewürz', 'Kartoffeln']);
    expect(parseShoppingText('Passierte Tomaten Milch Brot').map((i) => i.name)).toEqual(['Passierte Tomaten', 'Milch', 'Brot']);
    expect(parseShoppingText('Weizen Toast').map((i) => i.name)).toEqual(['Weizen Toast']);
    expect(parseShoppingText('Bio Eier').map((i) => i.name)).toEqual(['Bio Eier']);
  });
});

import { generalTerm, hasBrand } from '../../src/lib/products';
describe('Favoriten-Suchwort und Marke', () => {
  it('Geschmack ist nicht das Produkt, Marke nur als ganzes Wort', () => {
    expect(generalTerm('Cappuccino Schoko', 'CAFET')).toBe('Cappuccino');
    expect(generalTerm('Milka Alpenmilch Schokolade')).toBe('Schokolade');
    expect(hasBrand('Jacobs Weihnachtskaffee', 'ja')).toBe(false);
    expect(hasBrand('ja! Erdnüsse', 'ja')).toBe(true);
  });
});

import { repairItem } from '../../src/lib/products';
describe('Alte Einträge reparieren', () => {
  it('Schoko → Cappuccino, falsches Jacobs-Angebot weg, Richtiges bleibt', () => {
    expect(repairItem({ name: 'Schoko', note: 'CAFET · Cappuccino Schoko' })).toEqual({ name: 'Cappuccino' });
    expect(repairItem({ name: 'Kaffee', note: 'ja! · Extra löslicher Kaffee', pick: { title: 'Jacobs Weihnachtskaffee' } })).toEqual({ pick: null });
    expect(repairItem({ name: 'Kaffee', note: 'Jacobs · Krönung', pick: { title: 'Jacobs Krönung' } })).toBeNull();
    expect(repairItem({ name: 'Toast', note: 'Vollkorn' })).toBeNull();
  });
});

import { matchesForItem } from '../../src/lib/savings';
describe('Sorte grenzt ein', () => {
  const o = (id: string, title: string) => ({ id, title, price: 5, chain: 'X' });
  const offers = [o('1', 'Melitta Bella Crema Kaffee'), o('2', 'Nestlé Nescafé Classic'), o('3', 'Barissimo Löslicher Kaffee Gold'), o('4', 'Nescafé Dolce Gusto Kaffee')];
  it('löslich nur gegen löslich, Nescafé Classic zählt dazu', () => {
    expect(matchesForItem({ name: 'Kaffee', note: 'ja! · Extra löslicher Kaffee' }, offers).map((x) => x.id).sort()).toEqual(['2', '3']);
    expect(matchesForItem({ name: 'Kaffee', note: 'Pads' }, offers)).toEqual([]);
  });
});
