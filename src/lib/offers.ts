// Lädt die täglich vorbereiteten Angebotsdateien je Postleitzahl.
import type { Offer, Place, StoreOffer } from './savings';
import { fixOffer, isOfferUpcoming, isOfferValid } from './savings';
import { placeOffers, type StoresFile } from './stores';

export interface OfferFile {
  plz: string;
  updatedAt: string;
  offers: Offer[];
}

export interface OffersState {
  offers: StoreOffer[];
  /** Angebote, die in den nächsten Tagen beginnen */
  upcoming: StoreOffer[];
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

const storeCache = new Map<string, { at: number; file: StoresFile | null }>();
export async function loadStoresFile(plz: string, base = APP_ROOT): Promise<StoresFile | null> {
  const c = storeCache.get(plz);
  if (c && Date.now() - c.at < 60 * 60_000) return c.file;
  let file: StoresFile | null = null;
  try {
    const res = await fetch(`${base}data/stores/${plz}.json`, { cache: 'no-cache' });
    if (res.ok) file = (await res.json()) as StoresFile;
  } catch {
    file = c?.file ?? null;
  }
  storeCache.set(plz, { at: Date.now(), file });
  return file;
}

export async function loadOffers(places: Place[]): Promise<OffersState> {
  const active = places.filter((p) => p.active);
  const [files, storeFiles] = await Promise.all([Promise.all(active.map((p) => loadOfferFile(p.plz))), Promise.all(active.map((p) => loadStoresFile(p.plz)))]);
  const seen = new Set<string>();
  const seenSoon = new Set<string>();
  const upcoming: StoreOffer[] = [];
  const offers: StoreOffer[] = [];
  const missing: Place[] = [];
  let updatedAt: string | null = null;
  active.forEach((p, i) => {
    const f = files[i];
    if (!f) { missing.push(p); return; }
    if (!updatedAt || f.updatedAt < updatedAt) updatedAt = f.updatedAt;
    // Ältere Dateien hatten den Beginn einen Tag zu früh (UTC statt deutscher Tag)
    const list = (f as { dates?: string }).dates === 'berlin' ? f.offers : f.offers.map((o) => (o.from ? { ...o, from: nextDay(o.from) } : o));
    offers.push(...placeOffers(list.filter((o) => isOfferValid(o)).map(fixOffer), p, storeFiles[i], seen));
    upcoming.push(...placeOffers(list.filter((o) => isOfferUpcoming(o)).map(fixOffer), p, storeFiles[i], seenSoon));
  });
  return { offers, upcoming, missing, updatedAt };
}

export function nextDay(d: string): string {
  const t = new Date(d.slice(0, 10) + 'T12:00:00Z');
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

export function clearOfferCache() { cache.clear(); storeCache.clear(); }
