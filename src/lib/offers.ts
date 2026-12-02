// Lädt die täglich vorbereiteten Angebotsdateien je Postleitzahl.
import type { Offer, Place, StoreOffer } from './savings';
import { isOfferValid, storeName } from './savings';

export interface OfferFile {
  plz: string;
  updatedAt: string;
  offers: Offer[];
}

export interface OffersState {
  offers: StoreOffer[];
  missing: Place[];          // Orte, für die es noch keine Daten gibt
  updatedAt: string | null;  // ältester Datenstand
}

const cache = new Map<string, { at: number; file: OfferFile | null }>();

/** Alle Versionen teilen sich die Angebotsdaten im Hauptordner. */
export const APP_ROOT = import.meta.env.BASE_URL.replace(/v\d+\/$/, '');

export async function loadOfferFile(plz: string, base = APP_ROOT): Promise<OfferFile | null> {
  const c = cache.get(plz);
  if (c && Date.now() - c.at < 10 * 60_000) return c.file;
  let file: OfferFile | null = null;
  try {
    const res = await fetch(`${base}data/offers/${plz}.json`, { cache: 'no-cache' });
    if (res.ok) file = (await res.json()) as OfferFile;
  } catch {
    file = c?.file ?? null;
  }
  cache.set(plz, { at: Date.now(), file });
  return file;
}

export async function loadOffers(places: Place[]): Promise<OffersState> {
  const active = places.filter((p) => p.active);
  const files = await Promise.all(active.map((p) => loadOfferFile(p.plz)));
  const offers: StoreOffer[] = [];
  const missing: Place[] = [];
  let updatedAt: string | null = null;
  active.forEach((p, i) => {
    const f = files[i];
    if (!f) { missing.push(p); return; }
    if (!updatedAt || f.updatedAt < updatedAt) updatedAt = f.updatedAt;
    for (const o of f.offers) {
      if (!isOfferValid(o)) continue;
      offers.push({ ...o, place: p.name, store: storeName(o.chain, p.name) });
    }
  });
  return { offers, missing, updatedAt };
}

export function clearOfferCache() { cache.clear(); }
