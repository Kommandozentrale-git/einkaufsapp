import { describe, expect, it } from 'vitest';
import { locateChain, placeOffers, type StoresFile } from '../../src/lib/stores';

const st = (chain: string, city: string, inPlz: boolean, km: number) => ({ chain, name: chain, city, inPlz, km, lat: 0, lon: 0 });
const hofheim: StoresFile = { plz: '97461', updatedAt: '', stores: [st('Edeka', 'Hofheim i. UFr.', true, 0.4), st('Norma', 'Hofheim i. UFr.', true, 0.6), st('Aldi Süd', 'Hofheim i. UFr.', true, 0.8), st('Lidl', 'Haßfurt', false, 11.2), st('Kaufland', 'Schweinfurt', false, 30)] };
const P = { plz: '97461', name: 'Hofheim', active: true };

describe('Geschäfte je Ort', () => {
  it('Kette im Ort bleibt beim Ort', () => {
    expect(locateChain('Aldi Süd', P, hofheim)).toMatchObject({ store: 'Aldi Süd Hofheim', neighbour: false });
    expect(locateChain('E center', P, hofheim)?.store).toBe('E center Hofheim');
  });
  it('kein Lidl in Hofheim: der nächste in Haßfurt wird mit Ort genannt', () => {
    expect(locateChain('Lidl', P, hofheim)).toMatchObject({ store: 'Lidl Haßfurt', place: 'Haßfurt', neighbour: true, km: 11.2 });
  });
  it('zu weit weg oder gar nicht vorhanden: kein Vorschlag', () => {
    expect(locateChain('Kaufland', P, hofheim)).toBeNull();
    expect(locateChain('Penny', P, hofheim)).toBeNull();
  });
  it('ohne Daten wie bisher', () => {
    expect(locateChain('Lidl', P, null)?.store).toBe('Lidl Hofheim');
  });
  it('gleiches Angebot über zwei Orte nur einmal', () => {
    const o = { id: '1', title: 'Milch', price: 1, chain: 'Lidl', from: '2026-01-01', to: '2099-01-01' };
    const seen = new Set<string>();
    const a = placeOffers([o], P, hofheim, seen);
    const hass: StoresFile = { plz: '97437', updatedAt: '', stores: [st('Lidl', 'Haßfurt', true, 0.5), st('Rewe', 'Haßfurt', true, 1), st('Netto', 'Haßfurt', true, 1)] };
    const b = placeOffers([o], { plz: '97437', name: 'Haßfurt', active: true }, hass, seen);
    expect(a.map((x) => x.store)).toEqual(['Lidl Haßfurt']);
    expect(b).toEqual([]);
  });
});
