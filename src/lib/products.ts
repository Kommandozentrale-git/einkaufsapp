// Produkte per Foto: Strichcode aus dem Bild lesen und Name, Marke und Bild in Open Food Facts nachschlagen
// (freie Produktdatenbank, kostenlos, ohne Konto). Dazu passende Angebote aus den Prospekten finden.
import type { FavoriteDoc } from './backend';
import { categorize, isItemWord } from './categories';
import type { StoreOffer } from './savings';
import { FILLER_WORDS, matchesForItem, normalize } from './savings';

/** Bild auf höchstens `max` Pixel verkleinern. */
async function toCanvas(file: Blob, max: number): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

/** Kleines Vorschaubild als JPEG (ca. 10–25 KB), quadratisch zugeschnitten. */
export async function thumbnail(file: Blob, size = 240): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d')!.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.72);
}

let detector: Promise<{ detect: (s: ImageBitmapSource) => Promise<{ rawValue: string }[]> }> | null = null;
function getDetector() {
  detector ??= (async () => {
    // Erkennung läuft komplett auf dem Handy (ZXing), das Bild verlässt das Gerät nicht
    const [{ BarcodeDetector, prepareZXingModule }, wasm] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ]);
    prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasm.default : prefix + p) } });
    return new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
  })();
  return detector;
}

/** Liest einen Strichcode (EAN) aus einem Foto. null, wenn keiner zu sehen ist. */
export async function readBarcode(file: Blob): Promise<string | null> {
  const det = await getDetector();
  for (const max of [1600, 900, 2600]) {
    try {
      const found = await det.detect(await toCanvas(file, max));
      const code = found.map((f) => f.rawValue).find((v) => /^\d{8,14}$/.test(v));
      if (code) return code;
    } catch { /* nächste Größe */ }
  }
  return null;
}

export interface ProductInfo { name: string; brand?: string; quantity?: string; image?: string; stores?: string[] }

/** Schlägt einen Strichcode in Open Food Facts nach. null = unbekannt, wirft bei Netzproblemen. */
export async function lookupProduct(code: string): Promise<ProductInfo | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_de,generic_name_de,brands,quantity,image_front_small_url,stores&lc=de`, { signal: ctl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(String(res.status));
    const j = await res.json();
    const p = j.product;
    if (j.status === 0 || !p) return null;
    const name = String(p.product_name_de || p.product_name || p.generic_name_de || '').trim();
    if (!name) return null;
    const brand = String(p.brands ?? '').split(',')[0].trim() || undefined;
    const stores = String(p.stores ?? '').split(',').map((s: string) => s.trim()).filter(Boolean).slice(0, 6);
    return { name, brand, quantity: String(p.quantity ?? '').trim() || undefined, image: p.image_front_small_url || undefined, stores: stores.length ? stores : undefined };
  } finally {
    clearTimeout(t);
  }
}

/** Allgemeiner Begriff für Liste und Angebotssuche: "Weihenstephan Frische Vollmilch 3,5%" -> "Vollmilch". */
/** Allerweltswörter, die nichts über die Produktart sagen ("Original", "Classic" …). */
const FILLER = new Set([...FILLER_WORDS, 'bio', 'flasche', 'dose']);
const BRAND_NOISE = new Set(['company', 'gmbh', 'ag', 'co', 'kg', 'group', 'deutschland', 'germany', 'international', 'se', 'ltd', 'inc', 'the', 'und', 'gruppe', 'markenvertrieb', 'vertrieb']);

/** Kern der Marke ohne Firmenzusätze: "Coca-Cola Company" -> "coca cola". */
export function brandCore(brand?: string): string {
  const first = (brand ?? '').split(',')[0];
  return normalize(first).split(' ').filter((w) => w && !BRAND_NOISE.has(w)).join(' ');
}

/** Allgemeiner Begriff für die Angebotssuche, z. B. "Weihenstephan H-Milch 3,5%" -> "Milch", "Coca-Cola Original" -> "Cola". */
const FLAVOR = /^(schoko|vanille|erdbeer|erdbeere|himbeer|kirsch|karamell|caramel|zitrone|nuss|haselnuss|kokos|mango|pfirsich|apfel|banane|honig|zimt|minze|frucht|fruechte)$/;

/** Steht die Marke als eigenes Wort im Text? („ja!“ steckt nicht in „Jacobs“) */
export function hasBrand(text: string, brand: string): boolean {
  return !!brand && (' ' + normalize(text) + ' ').includes(' ' + brand + ' ');
}

export function generalTerm(name: string, brand?: string): string {
  const brandWords = new Set(brandCore(brand).split(' ').filter(Boolean));
  const all = name.split(/[\s,/()+&-]+/).map((w) => w.replace(/[^a-zA-ZäöüÄÖÜß]/g, '')).filter((w) => w.length >= 3 && !FILLER.has(normalize(w)));
  const notBrand = all.filter((w) => !brandWords.has(normalize(w)));
  // Bindestrich-Wörter auch im Ganzen prüfen ("H-Milch" -> "Milch" steckt drin)
  let known = notBrand.filter((w) => isItemWord(w));
  // „Cappuccino Schoko“ ist Cappuccino: Geschmacksrichtungen zählen nur, wenn sonst nichts passt
  if (known.length > 1) { const k = known.filter((w) => !FLAVOR.test(normalize(w))); if (k.length) known = k; }
  const knownBrand = all.filter((w) => isItemWord(w)); // z. B. "Cola" steckt in der Marke Coca-Cola
  const pick = known[known.length - 1] ?? knownBrand[knownBrand.length - 1] ?? notBrand[notBrand.length - 1] ?? all[all.length - 1] ?? '';
  return pick ? pick.charAt(0).toLocaleUpperCase('de-DE') + pick.slice(1).toLowerCase() : name;
}

export interface FavoriteOffer { offer: StoreOffer; exact: boolean }

/** Wo gibt es den Favoriten gerade im Angebot? Genau diese Marke zuerst, dann ähnliche, günstigste zuerst. */
export function offersForFavorite(f: Pick<FavoriteDoc, 'name' | 'brand' | 'onlyBrand'>, offers: StoreOffer[]): FavoriteOffer[] {
  const term = generalTerm(f.name, f.brand);
  const brand = brandCore(f.brand) || brandCore(f.name.split(' ')[0]);
  const out: FavoriteOffer[] = [];
  // Gleiche Suche wie auf der Liste: Suchwort plus Produktname als Sorte („löslich“ nur gegen löslich)
  const brandWords = new Set(brandCore(f.brand).split(' '));
  const sort = normalize(f.name).split(' ').filter((w) => !brandWords.has(w) && w !== brand).join(' ');
  for (const o of matchesForItem({ name: term, note: sort }, offers)) {
    const exact = hasBrand(`${o.brand ?? ''} ${o.title}`, brand);
    if (f.onlyBrand && !exact) continue;
    out.push({ offer: o, exact });
  }
  return out.sort((a, b) => Number(b.exact) - Number(a.exact) || a.offer.price - b.offer.price);
}

export interface FavoriteStatus { found: FavoriteOffer[]; soon: FavoriteOffer[]; /** alle kommenden passenden Angebote, auch ohne Preisvorteil */ soonAll: FavoriteOffer[]; best: FavoriteOffer | null; /** gegenüber dem auf dem Bon bezahlten Preis */ belowPaid: number | null; stockUp: boolean }

/** Haltbares lohnt sich auf Vorrat: Kaffee, Nudeln, Konserven, Getränke, Drogerie … */
const LONG_LIFE = new Set(['kaffee', 'vorrat', 'gewuerz', 'getraenke', 'haushalt', 'drogerie', 'suess']);

/** Alles, was die App zu einem Favoriten gerade weiß: jetzt im Angebot, bald im Angebot, günstiger als sonst? */
export function favoriteStatus(f: FavoriteDoc, offers: StoreOffer[], upcoming: StoreOffer[], preferStores: string[] = []): FavoriteStatus {
  const pref = (x: FavoriteOffer) => (preferStores.includes(x.offer.store) ? 0 : 1);
  const found = offersForFavorite(f, offers).sort((a, b) => Number(b.exact) - Number(a.exact) || a.offer.price - b.offer.price || pref(a) - pref(b));
  const best = found[0] ?? null;
  const now = best?.offer.price;
  // „Bald“ nur, wenn es wirklich günstiger wird als jetzt
  const soonAll = offersForFavorite(f, upcoming).filter((x) => !best?.exact || x.exact).sort((a, b) => a.offer.price - b.offer.price);
  const soon = soonAll.filter((x) => now == null || x.offer.price <= now - 0.1).sort((a, b) => a.offer.price - b.offer.price);
  const belowPaid = best && f.paid && best.offer.price < f.paid.price - 0.05 ? Math.round((1 - best.offer.price / f.paid.price) * 100) : null;
  const cat = categorize(generalTerm(f.name, f.brand)).id;
  const stockUp = !!belowPaid && belowPaid >= 25 && LONG_LIFE.has(cat);
  return { found, soon, soonAll, best, belowPaid, stockUp };
}

/** Alte Einträge reparieren, die mit früheren Fehlern angelegt wurden:
 *  „Schoko“ mit Notiz „CAFET · Cappuccino Schoko“ heißt richtig „Cappuccino“;
 *  „ja!“-Kaffee mit gewähltem „Jacobs“-Angebot („ja“ steckte in „Jacobs“) verliert die falsche Wahl. */
export function repairItem(it: { name: string; note?: string | null; pick?: { title: string } | null }): { name?: string; pick?: null } | null {
  const segs = (it.note ?? '').split(' · ').map((x) => x.trim()).filter(Boolean);
  if (segs.length < 2) return null;
  const out: { name?: string; pick?: null } = {};
  if (FLAVOR.test(normalize(it.name))) {
    const term = generalTerm(segs.slice(1).join(' '), segs[0]);
    if (term && normalize(term) !== normalize(it.name) && isItemWord(term)) out.name = term;
  }
  const b = brandCore(segs[0]);
  if (it.pick && b && !isItemWord(segs[0]) && !hasBrand(it.pick.title, b) && normalize(it.pick.title).split(' ').some((w) => w !== b && w.startsWith(b))) out.pick = null;
  return Object.keys(out).length ? out : null;
}
