// Produkte per Foto: Strichcode aus dem Bild lesen und Name, Marke und Bild in Open Food Facts nachschlagen
// (freie Produktdatenbank, kostenlos, ohne Konto). Dazu passende Angebote aus den Prospekten finden.
import type { FavoriteDoc } from './backend';
import { isItemWord } from './categories';
import type { StoreOffer } from './savings';
import { normalize, offerMatchesItem } from './savings';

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
export function generalTerm(name: string, brand?: string): string {
  const brandWords = new Set(normalize(brand ?? '').split(' ').filter(Boolean));
  const words = name.split(/[\s,/()]+/).filter((w) => /[a-zA-ZäöüÄÖÜß]{3,}/.test(w) && !brandWords.has(normalize(w)));
  const known = words.filter((w) => isItemWord(w.replace(/[^a-zA-ZäöüÄÖÜß-]/g, '')));
  const pick = (known.length ? known[known.length - 1] : words[words.length - 1] ?? name).replace(/[^a-zA-ZäöüÄÖÜß-]/g, '');
  return pick ? pick.charAt(0).toLocaleUpperCase('de-DE') + pick.slice(1) : name;
}

export interface FavoriteOffer { offer: StoreOffer; exact: boolean }

/** Wo gibt es den Favoriten gerade im Angebot? Genau diese Marke zuerst, dann ähnliche, günstigste zuerst. */
export function offersForFavorite(f: Pick<FavoriteDoc, 'name' | 'brand'>, offers: StoreOffer[]): FavoriteOffer[] {
  const term = generalTerm(f.name, f.brand);
  const brand = normalize(f.brand ?? '');
  const out: FavoriteOffer[] = [];
  for (const o of offers) {
    if (!offerMatchesItem(o, term)) continue;
    const exact = !!brand && normalize(`${o.brand ?? ''} ${o.title}`).includes(brand);
    out.push({ offer: o, exact });
  }
  return out.sort((a, b) => Number(b.exact) - Number(a.exact) || a.offer.price - b.offer.price);
}
