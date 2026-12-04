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

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Holt eine Datei mit bis zu drei Versuchen (schwaches Netz beim Öffnen der App auf dem Handy). */
async function fetchJson<T>(url: string): Promise<T | null> {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 404) return null;
    } catch { /* nächster Versuch */ }
    await wait(i === 0 ? 800 : 2500);
  }
  return null;
}

export async function loadOfferFile(plz: string, base = APP_ROOT): Promise<OfferFile | null> {
  const c = cache.get(plz);
  // Gute Daten 10 Minuten merken; ein Fehlschlag wird nicht gemerkt, damit es gleich wieder versucht wird
  if (c?.file && Date.now() - c.at < 10 * 60_000) return c.file;
  const file = await fetchJson<OfferFile>(`${base}data/offers/${plz}.json`);
  if (file && Array.isArray(file.offers)) { cache.set(plz, { at: Date.now(), file }); return file; }
  return c?.file ?? null; // lieber die letzten guten Angebote zeigen als gar keine
}

const storeCache = new Map<string, { at: number; file: StoresFile | null }>();
export async function loadStoresFile(plz: string, base = APP_ROOT): Promise<StoresFile | null> {
  const c = storeCache.get(plz);
  if (c && Date.now() - c.at < 60 * 60_000) return c.file;
  const file = (await fetchJson<StoresFile>(`${base}data/stores/${plz}.json`)) ?? c?.file ?? null;
  if (file) storeCache.set(plz, { at: Date.now(), file });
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
