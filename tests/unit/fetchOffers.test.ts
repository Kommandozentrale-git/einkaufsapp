import { describe, expect, it } from 'vitest';
// @ts-expect-error Skript ohne Typen
import { mapOffer, normalizeChain } from '../../scripts/fetch-offers.mjs';

describe('Angebotsabruf: Daten umwandeln', () => {
  const raw = {
    id: 12345, price: 0.99, oldPrice: 1.29, referencePrice: 0.99, quantity: 1,
    unit: { shortName: 'l' }, description: 'Frische Vollmilch 3,5 % Fett',
    brand: { name: 'Weihenstephan' }, product: { name: 'Frische Vollmilch' },
    advertisers: [{ name: 'EDEKA' }], validityDates: [{ from: '2026-12-01T00:00:00Z', to: '2026-12-06T23:59:00Z' }],
  };
  it('übernimmt Preis, statt-Preis, Grundpreis und Laufzeit', () => {
    const o = mapOffer(raw, 'milch');
    expect(o).toMatchObject({ id: '12345', title: 'Weihenstephan Frische Vollmilch', price: 0.99, oldPrice: 1.29, refPrice: 0.99, refUnit: 'l', chain: 'Edeka', from: '2026-12-01', to: '2026-12-06', terms: ['milch'] });
    expect(o.coupon).toBeUndefined();
  });
  it('erkennt App- und Kartenangebote', () => {
    expect(mapOffer({ ...raw, description: 'Nur mit Lidl Plus', advertisers: [{ name: 'Lidl' }] }, 'x')).toMatchObject({ coupon: true, couponHint: 'nur mit Lidl Plus' });
    expect(mapOffer({ ...raw, description: 'Mit der Kaufland Card', advertisers: [{ name: 'Kaufland' }] }, 'x')).toMatchObject({ coupon: true, couponHint: 'nur mit Kaufland Card' });
  });
  it('verwirft unbrauchbare Einträge', () => {
    expect(mapOffer({ ...raw, price: null }, 'x')).toBeNull();
    expect(mapOffer({ ...raw, advertisers: [] }, 'x')).toBeNull();
  });
  it('vereinheitlicht Händlernamen', () => {
    expect(normalizeChain('Netto Marken-Discount')).toBe('Netto');
    expect(normalizeChain('ALDI SÜD')).toBe('Aldi Süd');
    expect(normalizeChain('REWE')).toBe('Rewe');
  });
});
