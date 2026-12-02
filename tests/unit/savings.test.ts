import { describe, expect, it } from 'vitest';
import { priceKey, computeSavings, costForOffer, matchesForItem, offerMatchesItem, parsePackSize, type Item, type StoreOffer, type KnownPrice } from '../../src/lib/savings';

const offer = (o: Partial<StoreOffer> & { id: string; title: string; price: number; chain: string; place: string }): StoreOffer =>
  ({ store: `${o.chain} ${o.place}`, ...o }) as StoreOffer;

describe('Angebote zuordnen', () => {
  it('passt zu Komposita mit gleichem Grundwort', () => {
    expect(offerMatchesItem({ title: 'Weihenstephan Frische Vollmilch' } as StoreOffer, 'Milch')).toBe(true);
    expect(offerMatchesItem({ title: 'Milka Milchschokolade' } as StoreOffer, 'Milch')).toBe(false);
    expect(offerMatchesItem({ title: 'Kerrygold Süßrahmbutter' } as StoreOffer, 'Butter')).toBe(true);
    expect(offerMatchesItem({ title: 'Butterkekse' } as StoreOffer, 'Butter')).toBe(false);
    expect(offerMatchesItem({ title: 'Freiland-Eier Gr. M' } as StoreOffer, 'Eier')).toBe(true);
    expect(offerMatchesItem({ title: 'Bio Freilandeier' } as StoreOffer, 'Bio Eier')).toBe(true);
    expect(offerMatchesItem({ title: 'Freilandeier' } as StoreOffer, 'Bio Eier')).toBe(false);
    expect(offerMatchesItem({ title: 'Äpfel Elstar' } as StoreOffer, 'Apfel')).toBe(false); // Umlaut-Plural nicht erkannt – bewusst streng
    expect(offerMatchesItem({ title: 'Tafeläpfel' } as StoreOffer, 'Äpfel')).toBe(true);
  });
});

describe('Kosten nach Menge', () => {
  it('nutzt Grundpreis bei kg', () => {
    expect(costForOffer({ qty: 500, unit: 'g' }, { refPrice: 7.98, refUnit: 'kg', price: 3.99 } as StoreOffer)).toBe(3.99);
    expect(costForOffer({ qty: 2, unit: 'kg' }, { refPrice: 1.5, refUnit: 'kg', price: 3 } as StoreOffer)).toBe(3);
  });
  it('rechnet Packungen aus Packungsgröße', () => {
    expect(costForOffer({ qty: 3, unit: 'l' }, { price: 1.09, packSize: '1 l' } as StoreOffer)).toBe(3.27);
    expect(costForOffer({ qty: 750, unit: 'g' }, { price: 2, packSize: '500 g' } as StoreOffer)).toBe(4);
  });
  it('multipliziert Stückzahl', () => {
    expect(costForOffer({ qty: 3, unit: 'Pck' }, { price: 1.49 } as StoreOffer)).toBe(4.47);
  });
  it('liest Packungsgrößen', () => {
    expect(parsePackSize('500 g')).toEqual({ amount: 0.5, base: 'kg' });
    expect(parsePackSize('1,5 l')).toEqual({ amount: 1.5, base: 'l' });
    expect(parsePackSize('10 Stück')).toBeNull();
  });
});

describe('Sparvorschlag', () => {
  const items: Item[] = [
    { id: 'a', name: 'Milch', qty: 2, unit: 'Stk', done: false },
    { id: 'b', name: 'Kaffee', qty: 1, unit: 'Pck', done: false },
    { id: 'c', name: 'Butter', qty: 1, unit: 'Stk', done: false },
    { id: 'd', name: 'Klopapier', qty: 1, unit: 'Pck', done: false },
    { id: 'e', name: 'Erledigt', qty: 1, unit: 'Stk', done: true },
  ];
  const offers: StoreOffer[] = [
    offer({ id: '1', title: 'H-Milch 1,5%', price: 0.89, oldPrice: 1.09, chain: 'Lidl', place: 'Haßfurt' }),
    offer({ id: '2', title: 'Vollmilch', price: 0.99, oldPrice: 1.09, chain: 'Edeka', place: 'Hofheim' }),
    offer({ id: '3', title: 'Jacobs Krönung Kaffee', price: 4.99, oldPrice: 8.49, chain: 'Kaufland', place: 'Haßfurt' }),
    offer({ id: '4', title: 'Kerrygold Butter', price: 1.99, oldPrice: 2.79, chain: 'Edeka', place: 'Hofheim', coupon: true }),
  ];
  const known = new Map<string, KnownPrice>();

  it('findet die günstigste Kombination', () => {
    const r = computeSavings(items, offers, known, 2);
    const best = r.plans[0];
    expect(best.stores.sort()).toEqual(['Edeka Hofheim', 'Kaufland Haßfurt']);
    // Milch 2x1,09 (kein Lidl) + Kaffee 4,99 + Butter 1,99 = 9,16 ; mit Edeka Milch 2x0,99 = 1,98 -> 8,96
    expect(best.total).toBe(8.96);
    expect(best.savings).toBe(round(2.18 + 8.49 + 2.79 - 8.96));
    expect(r.unpriced.map((i) => i.id)).toEqual(['d']);
    expect(r.analyses.find((a) => a.item.id === 'e')).toBeUndefined();
  });
  it('mit einem Geschäft', () => {
    const r = computeSavings(items, offers, known, 1);
    expect(r.plans.every((p) => p.stores.length === 1)).toBe(true);
    // Mehr von der Liste zählt vor einer einzelnen großen Ersparnis
    expect(r.plans[0].stores).toEqual(['Edeka Hofheim']);
  });
  it('größtes Einsparpotenzial pro Artikel', () => {
    const r = computeSavings(items, offers, known, 2);
    expect(r.topItems[0].item.name).toBe('Kaffee');
    expect(r.topItems[0].saving).toBe(3.5);
  });
  it('nutzt eigene Preise', () => {
    const k = new Map<string, KnownPrice>([[priceKey('Klopapier'), { name: 'Klopapier', price: 3.5, unit: 'Pck' }]]);
    const r = computeSavings(items, offers, k, 2);
    expect(r.unpriced).toHaveLength(0);
    expect(r.plans[0].total).toBe(round(8.96 + 3.5));
  });
});

function round(n: number) { return Math.round(n * 100) / 100; }

describe('Stückpackungen', () => {
  const eier = { id: 'e', title: 'Freiland-Eier Gr. M 10er', price: 2.29, chain: 'Netto', to: '2099-12-31' } as any;
  it('10 Eier sind eine 10er-Packung', () => {
    expect(costForOffer({ qty: 10, unit: 'Stk' }, eier)).toBe(2.29);
    expect(costForOffer({ qty: 6, unit: 'Stk' }, eier)).toBe(2.29);
    expect(costForOffer({ qty: 20, unit: 'Stk' }, eier)).toBe(4.58);
  });
  it('2 Klopapier bei 8er-Packung sind 2 Packungen', () => {
    expect(costForOffer({ qty: 2, unit: 'Stk' }, { ...eier, title: 'Toilettenpapier 8 x 150 Blatt', price: 3 })).toBe(6);
  });
});

describe('ganze Packungen', () => {
  const base = { id: 'x', store: 'Lidl', chain: 'Lidl', title: 'Hackfleisch Gemischt XXL' } as const;
  it('500 g aus einer 1,2-kg-Packung kosten die ganze Packung', () => {
    expect(costForOffer({ qty: 500, unit: 'g' }, { ...base, price: 6.99, packSize: '1,2 kg', refPrice: 5.83, refUnit: 'kg' } as never)).toBe(6.99);
  });
  it('Theke (je 100 g) wird anteilig gerechnet', () => {
    expect(costForOffer({ qty: 500, unit: 'g' }, { ...base, price: 0.99, packSize: '100 g', refPrice: 9.9, refUnit: 'kg' } as never)).toBe(4.95);
  });
  it('lose Äpfel je kg anteilig', () => {
    expect(costForOffer({ qty: 1.5, unit: 'kg' }, { ...base, title: 'Äpfel', price: 1.99, packSize: '1 kg', refPrice: 1.99, refUnit: 'kg' } as never)).toBe(2.99);
  });
});

describe('Sorte grenzt ein', () => {
  const o = (id: string, title: string, price: number) => offer({ id, title, price, chain: 'Rewe', place: 'Hofheim' });
  const offers = [o('1', 'Gemischtes Hackfleisch', 0.99), o('2', 'Schweineschnitzel', 5.99), o('3', 'Tulip Frühstücksfleisch', 2.49), o('4', 'Rinderhackfleisch', 4.59)];
  it('„Fleisch“ ohne Sorte bekommt kein geratenes Angebot', () => {
    expect(matchesForItem({ name: 'Fleisch' }, offers)).toEqual([]);
  });
  it('„Fleisch“ mit Sorte Hackfleisch sucht Hackfleisch', () => {
    expect(matchesForItem({ name: 'Fleisch', note: 'Hackfleisch' }, offers).map((x) => x.id).sort()).toEqual(['1', '4']);
  });
  it('Sorte „Rind“ grenzt Hackfleisch ein', () => {
    expect(matchesForItem({ name: 'Hackfleisch', note: 'Rind' }, offers).map((x) => x.id)).toEqual(['4']);
  });
  it('Sorte ohne Treffer: alle passenden bleiben', () => {
    expect(matchesForItem({ name: 'Hackfleisch', note: 'Lamm' }, offers).map((x) => x.id).sort()).toEqual(['1', '4']);
  });
});
