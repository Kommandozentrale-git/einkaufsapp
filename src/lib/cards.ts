// Kundenkarten (Payback, DeutschlandCard, Rossmann …) als Strichcode zum Vorzeigen an der Kasse.
// Bleiben nur auf diesem Handy (persönlich), das Bild wird beim Anlegen erzeugt und funktioniert danach ohne Internet.

export interface LoyaltyCard { id: string; name: string; code: string; format: string; svg: string; at: number }

const KEY = 'einkaufsapp-karten';
export const CARD_NAMES = ['Payback', 'DeutschlandCard', 'Rossmann', 'dm', 'Edeka', 'Rewe', 'Netto', 'Kaufland', 'Müller', 'Thomas Philipps', 'IKEA Family', 'Tankstelle'];

export function loadCards(): LoyaltyCard[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}
export function saveCards(c: LoyaltyCard[]) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* voll */ }
}

/** Format aus dem Foto (barcode-detector) → Format für den Writer */
const TO_WRITER: Record<string, string> = { code_128: 'Code128', ean_13: 'EAN13', ean_8: 'EAN8', upc_a: 'UPCA', upc_e: 'UPCE', code_39: 'Code39', itf: 'ITF', qr_code: 'QRCode', data_matrix: 'DataMatrix', pdf417: 'PDF417', codabar: 'Codabar', code_93: 'Code93', aztec: 'AztecCode' };

/** Ohne Foto eingetippt: 13 Ziffern = EAN-13, sonst Code 128 (das nutzen die meisten Karten). */
export function guessFormat(code: string): string {
  if (/^\d{13}$/.test(code) && eanOk(code)) return 'EAN13';
  if (/^\d{8}$/.test(code) && eanOk(code)) return 'EAN8';
  return 'Code128';
}
function eanOk(code: string): boolean {
  const d = code.split('').map(Number);
  const check = d.pop()!;
  const sum = d.reverse().reduce((s, x, i) => s + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

let writer: Promise<typeof import('zxing-wasm/writer')> | null = null;
export async function drawCode(code: string, format: string): Promise<string> {
  writer ??= (async () => {
    const [mod, wasm] = await Promise.all([import('zxing-wasm/writer'), import('zxing-wasm/writer/zxing_writer.wasm?url')]);
    mod.prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasm.default : prefix + p) } });
    return mod;
  })();
  const w = await writer;
  const fmt = TO_WRITER[format] ?? format;
  const r = await w.writeBarcode(code, { format: fmt as never, scale: 0, withQuietZones: true, withHRT: false });
  if (r.error || !r.svg) {
    if (fmt !== 'Code128') return drawCode(code, 'Code128');
    throw new Error(r.error || 'Strichcode ließ sich nicht erzeugen');
  }
  return scalable(r.svg);
}

/** Das erzeugte SVG hat feste Pixelmaße: zum Vorzeigen auf volle Breite skalierbar machen. */
export function scalable(svg: string): string {
  const body = svg.replace(/<\?xml[^>]*>/, '').replace(/<!DOCTYPE[^>]*>/, '').trim();
  const m = body.match(/<svg([^>]*)\swidth="([\d.]+)"\s+height="([\d.]+)"/);
  if (!m) return body;
  return body.replace(/<svg([^>]*)\swidth="[\d.]+"\s+height="[\d.]+"/, `<svg$1 viewBox="0 0 ${m[2]} ${m[3]}" width="100%" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges"`);
}

let reader: Promise<{ detect: (s: ImageBitmapSource) => Promise<{ rawValue: string; format: string }[]> }> | null = null;
/** Liest Nummer und Art des Codes von einem Foto der Karte. */
export async function readCard(file: Blob): Promise<{ code: string; format: string } | null> {
  reader ??= (async () => {
    const [{ BarcodeDetector, prepareZXingModule }, wasm] = await Promise.all([import('barcode-detector/ponyfill'), import('zxing-wasm/reader/zxing_reader.wasm?url')]);
    prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? wasm.default : prefix + p) } });
    return new BarcodeDetector({ formats: ['code_128', 'ean_13', 'ean_8', 'upc_a', 'code_39', 'itf', 'qr_code', 'data_matrix', 'pdf417', 'codabar', 'code_93', 'aztec'] });
  })();
  const det = await reader;
  for (const max of [1600, 1000, 2400]) {
    try {
      const bmp = await createImageBitmap(file);
      const f = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
      c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close?.();
      const found = await det.detect(c);
      if (found[0]?.rawValue) return { code: found[0].rawValue, format: found[0].format };
    } catch { /* nächste Größe */ }
  }
  return null;
}
