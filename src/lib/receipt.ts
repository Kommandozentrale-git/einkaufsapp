// Kassenbon lesen (Versuch): Texterkennung läuft komplett auf dem Handy (Tesseract), danach werden
// Artikelzeilen mit Preis, das Geschäft und die Summe herausgesucht. Der Nutzer prüft alles vor dem Übernehmen.

export interface ReceiptLine { text: string; price: number; qty: number }
export interface Receipt { chain: string | null; lines: ReceiptLine[]; total: number | null }

const CHAINS: [RegExp, string][] = [
  [/\blidl\b/i, 'Lidl'], [/\baldi\b/i, 'Aldi'], [/\brewe\b/i, 'Rewe'], [/\be\s?center\b/i, 'E center'], [/\bedeka\b/i, 'Edeka'],
  [/\bkaufland\b/i, 'Kaufland'], [/\bnetto\b/i, 'Netto'], [/\bpenny\b/i, 'Penny'], [/\bnorma\b/i, 'Norma'], [/\bglobus\b/i, 'Globus'],
  [/\bdm[-\s]?drogerie|\bdm\b/i, 'dm'], [/\brossmann\b/i, 'Rossmann'], [/\bm[uü]ller\b/i, 'Müller'],
];

// Zeilen, die keine Artikel sind
const SKIP = /(summe|zu zahlen|gesamt|total|mwst|ust|netto\s+brutto|brutto|steuer|bar\b|gegeben|r[uü]ckgeld|wechselgeld|ec[- ]?karte|kartenzahlung|girocard|visa|mastercard|kreditkarte|zahlung|betrag|tse|kasse|bon[- ]?nr|beleg|filiale|uhrzeit|datum|vielen dank|danke|www\.|tel\.|ust-?id|st\.?-?nr|rabatt gesamt|punkte|payback|coupon gesamt|anzahl artikel|posten)/i;

function num(s: string): number {
  return parseFloat(s.replace(/\s/g, '').replace(',', '.'));
}

/** Zerlegt den erkannten Text eines Kassenbons. */
export function parseReceipt(text: string): Receipt {
  const raw = text.split(/\r?\n/).map((l) => l.replace(/[|_]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  let chain: string | null = null;
  for (const l of raw.slice(0, 8)) {
    for (const [re, name] of CHAINS) if (re.test(l)) { chain = name; break; }
    if (chain) break;
  }
  if (!chain) for (const l of raw) { for (const [re, name] of CHAINS) if (re.test(l)) { chain = name; break; } if (chain) break; }

  let total: number | null = null;
  const lines: ReceiptLine[] = [];
  let pendingQty: number | null = null;
  for (const l of raw) {
    const t = l.match(/(?:summe|zu zahlen|gesamt)\D*(\d+[,.]\s?\d{2})/i);
    if (t) { total ??= num(t[1]); continue; }
    // Mengenzeile: "2 x 0,99" oder "2 Stk x 0,99"
    const q = l.match(/^(\d+)\s*(?:stk\.?|st\.?)?\s*[x×*]\s*(\d+[,.]\d{2})\s*(?:eur|€)?$/i);
    if (q) { pendingQty = parseInt(q[1], 10); continue; }
    if (SKIP.test(l)) continue;
    // Artikel: Text, dann Preis am Zeilenende, evtl. Steuerkennzeichen (A/B/1/2) dahinter
    // (eine überzählige Ziffer am Ende kommt bei der Erkennung öfter vor: "1,099 A")
    const m = l.match(/^(.*?[a-zA-ZäöüÄÖÜß].*?)\s+(-?\d{1,3}[,.]\s?\d{2})\d?\s*(?:€|eur)?\s*(?:[ab12*]{1,2})?$/i);
    if (!m) continue;
    let name = m[1].replace(/\b\d+\s*[x×]\s*\d+[,.]\d{2}\b/i, '').replace(/[^a-zA-ZäöüÄÖÜß0-9%,.\-\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const price = num(m[2]);
    if (!name || name.replace(/[^a-zA-ZäöüÄÖÜß]/g, '').length < 3 || !Number.isFinite(price)) continue;
    // Pfand und Rabatte nicht als Artikel
    if (/pfand|leergut|rabatt|nachlass|coupon|preisvorteil/i.test(name) || price <= 0) { pendingQty = null; continue; }
    // "2 x MILCH 2,18" am Zeilenanfang
    let qty = pendingQty ?? 1;
    const lead = name.match(/^(\d{1,2})\s*[x×]\s+(.*)$/i);
    if (lead) { qty = parseInt(lead[1], 10); name = lead[2]; }
    lines.push({ text: name, price, qty });
    pendingQty = null;
  }
  return { chain, lines, total };
}

/** Lesbarer Name aus der Bon-Abkürzung: "MILSANI H-MILCH 3,5% 1L" -> "Milsani H-Milch 3,5% 1l". */
export function prettyName(s: string): string {
  return s.toLowerCase().replace(/(^|[\s-])([a-zäöü])/g, (_, a, b) => a + b.toUpperCase()).replace(/(\d)L\b/g, '$1l');
}

type OcrWord = { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } };
type OcrData = { text: string; blocks?: { paragraphs: { lines: { words: OcrWord[] }[] }[] }[] | null };
let worker: Promise<{ recognize: (img: Blob | HTMLCanvasElement, o?: object, out?: object) => Promise<{ data: OcrData }> }> | null = null;
let progress: ((p: number) => void) | undefined;

/** Texterkennung auf dem Handy. Lädt beim ersten Mal ca. 11 MB, danach aus dem Speicher. */
function getWorker(root: string) {
  worker ??= (async () => {
    const { createWorker } = await import('tesseract.js');
    const w = await createWorker('deu', 1, {
      workerPath: `${root}ocr/worker.min.js`,
      corePath: `${root}ocr/`,
      langPath: `${root}ocr/`,
      gzip: true,
      logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') progress?.(m.progress); },
    });
    return w as never;
  })();
  return worker;
}

export async function readReceiptText(file: Blob, root: string, onProgress?: (p: number) => void): Promise<string> {
  progress = onProgress;
  const w = await getWorker(root);
  // Graustufen und größer: hilft bei blassen Thermobons
  const bmp = await createImageBitmap(file);
  const scale = Math.min(2, 2200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.filter = 'grayscale(1) contrast(1.4)';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const { data } = await w.recognize(c);
  return data.text;
}

/** Foto einer Packung ohne Strichcode: gut lesbare Wörter, die größten zuerst (Marke und Produktname stehen meist groß drauf). */
export async function readPackageWords(file: Blob, root: string): Promise<string[]> {
  progress = undefined;
  const w = await getWorker(root);
  const bmp = await createImageBitmap(file);
  const scale = Math.min(2, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.filter = 'grayscale(1) contrast(1.3)';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const { data } = await w.recognize(c, {}, { blocks: true, text: true });
  const words: OcrWord[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) words.push(...l.words);
  const seen = new Set<string>();
  return words
    .map((x) => ({ t: x.text.replace(/^[^\p{L}\d&]+|[^\p{L}\d&!]+$/gu, ''), h: x.bbox.y1 - x.bbox.y0, c: x.confidence }))
    // Nur sicher erkannte, echte Wörter (keine Zahlenreste, keine Einzelbuchstaben)
    .filter((x) => x.c >= 65 && x.t.length >= 2 && /\p{L}/u.test(x.t) && !/^\d/.test(x.t) && (x.t.match(/\p{L}/gu)?.length ?? 0) >= x.t.length * 0.6)
    .sort((a, b) => b.h - a.h)
    .filter((x) => { const k = x.t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 6)
    .map((x) => (x.t === x.t.toUpperCase() && x.t.length > 3 ? prettyName(x.t) : x.t));
}
