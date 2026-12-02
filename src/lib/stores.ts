// Welche Geschäfte gibt es an einem Ort wirklich? Daten aus OpenStreetMap (public/data/stores/<plz>.json).
// Prospekt-Angebote gelten für eine Region; ohne diese Prüfung würde z. B. ein Lidl „in Hofheim“ erscheinen,
// obwohl der nächste Lidl in Haßfurt steht.
import type { Offer, Place, StoreOffer } from './savings';
import { storeName } from './savings';

export interface OsmStore { chain: string; name: string; street?: string; city?: string; postcode?: string; lat: number; lon: number; inPlz: boolean; km: number | null }
export interface StoresFile { plz: string; town?: string; updatedAt: string; stores: OsmStore[] }

/** Bis zu dieser Entfernung zeigen wir ein Geschäft aus dem Nachbarort (mit dessen Namen) an. */
export const MAX_KM = 20;

const SAME: Record<string, string[]> = { Edeka: ['Edeka', 'E center', 'Marktkauf'], 'E center': ['E center', 'Edeka'], Netto: ['Netto'], 'Aldi Süd': ['Aldi Süd', 'Aldi'] };
const norm = (s: string) => s.toLowerCase().replace(/[^a-zäöüß]/g, '');
function sameChain(offerChain: string, storeChain: string): boolean {
  const alts = SAME[offerChain] ?? [offerChain];
  const sc = norm(storeChain);
  return alts.some((a) => { const n = norm(a); return sc === n || sc.startsWith(n); });
}

export interface StoreInfo { place: string; store: string; km?: number; street?: string; neighbour: boolean }

/** Ordnet eine Kette dem tatsächlichen Geschäft zu: im Ort, sonst das nächste im Umkreis, sonst null (nicht in der Nähe). */
export function locateChain(chain: string, place: Place, file: StoresFile | null): StoreInfo | null {
  const fallback: StoreInfo = { place: place.name, store: storeName(chain, place.name), neighbour: false };
  if (!file || file.stores.length < 3) return fallback; // ohne verlässliche Daten wie bisher
  const mine = file.stores.filter((s) => sameChain(chain, s.chain));
  const local = mine.find((s) => s.inPlz);
  if (local) return { ...fallback, street: local.street, km: local.km ?? undefined };
  const near = mine.filter((s) => s.km != null && s.km <= MAX_KM).sort((a, b) => (a.km ?? 0) - (b.km ?? 0))[0];
  if (!near) return null;
  const town = near.city || (near.postcode ? `PLZ ${near.postcode}` : `${Math.round(near.km ?? 0)} km von ${place.name}`);
  return { place: town, store: storeName(chain, town), km: near.km ?? undefined, street: near.street, neighbour: true };
}

/** Angebote eines Ortes den echten Geschäften zuordnen; doppelte (gleiches Geschäft über zwei Orte) fallen weg. */
export function placeOffers(offers: Offer[], place: Place, file: StoresFile | null, seen: Set<string>): StoreOffer[] {
  const memo = new Map<string, StoreInfo | null>();
  const out: StoreOffer[] = [];
  for (const o of offers) {
    if (!memo.has(o.chain)) memo.set(o.chain, locateChain(o.chain, place, file));
    const info = memo.get(o.chain);
    if (!info) continue;
    const key = info.store + '|' + o.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...o, place: info.place, store: info.store });
  }
  return out;
}
