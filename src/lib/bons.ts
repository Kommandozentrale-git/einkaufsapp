// Kassenbons merken: was ihr wo gekauft habt und wie viel je Warengruppe im Monat.
// Bons kürzen Namen stark ab („HACKFL.GEM.“, „H-MILCH 3,5%“); die Warengruppe ist daher eine Schätzung,
// die ihr antippen und berichtigen könnt. Eine Berichtigung merkt sich die App für den nächsten Bon.
import { historyKey } from './backend';
import { categorize } from './categories';
import { round2 } from './savings';

export interface BonLine { n: string; p: number; c: string }
export interface Bon { at: number; store: string; total: number; lines: BonLine[] }

/** Monat in deutscher Ortszeit, z. B. "2026-12" */
export function localMonth(t = Date.now()): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Häufige Bon-Abkürzungen -> ganzes Wort (nur für die Zuordnung, der Name bleibt wie gelesen)
const ABBR: [RegExp, string][] = [
  [/\bhackfl\w*/g, 'hackfleisch'], [/\bh-?milch\b|\bvollm\w*|\bfr\.?\s?milch/g, 'milch'], [/\bschok\w*/g, 'schokolade'],
  [/\bjogh?\w*|\bjog\.?\b/g, 'joghurt'], [/\bkart\b|\bkartof\w*/g, 'kartoffeln'], [/\bzwieb\w*/g, 'zwiebeln'], [/\btom\b|\btomat\w*/g, 'tomaten'],
  [/\bban\b|\bbanan\w*/g, 'bananen'], [/\bkaes\w*|\bkäs\w*/g, 'kaese'], [/\bwurstw\w*/g, 'wurst'], [/\bsemm\w*|\bbroetch\w*|\bbrötch\w*/g, 'semmel'],
  [/\bmineralw\w*|\bmin\.?wa\w*|\btafelw\w*/g, 'wasser'], [/\btoilettenp\w*|\bklopap\w*|\btoi\.?pap\w*/g, 'klopapier'], [/\bkaff\b|\bkaffe\b/g, 'kaffee'],
  [/\bhaehn\w*|\bhähn\w*/g, 'haehnchen'], [/\bschwei\w*/g, 'schwein fleisch'], [/\brind\w*/g, 'rind fleisch'], [/\bputen\w*/g, 'pute'],
  [/\bbutt\b/g, 'butter'], [/\bsahn\b/g, 'sahne'], [/\bapf\b|\baepf\w*|\bäpf\w*/g, 'apfel'], [/\bgurk\w*/g, 'gurke'], [/\bpapr\b/g, 'paprika'],
];

export function expandBon(name: string): string {
  let s = name.toLowerCase().replace(/[.]/g, ' ');
  for (const [re, w] of ABBR) s = s.replace(re, w);
  return s.replace(/\d+([.,]\d+)?\s?(%|kg|g|l|ml|st|stk)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Warengruppe einer Bon-Zeile: eure Berichtigung zuerst, sonst geschätzt. */
export function bonCategory(name: string, learned: Record<string, string> = {}): string {
  return learned[historyKey(name)] ?? categorize(expandBon(name)).id;
}

export interface MonthSummary { total: number; n: number; byCat: { c: string; sum: number; lines: (BonLine & { id: string; i: number; store: string; at: number })[] }[] }

export function monthSummary(bons: Record<string, Bon> = {}): MonthSummary {
  const map = new Map<string, MonthSummary['byCat'][number]>();
  let total = 0;
  for (const [id, b] of Object.entries(bons)) {
    b.lines.forEach((l, i) => {
      total += l.p;
      const g = map.get(l.c) ?? { c: l.c, sum: 0, lines: [] };
      g.sum += l.p;
      g.lines.push({ ...l, id, i, store: b.store, at: b.at });
      map.set(l.c, g);
    });
  }
  const byCat = [...map.values()].map((g) => ({ ...g, sum: round2(g.sum), lines: g.lines.sort((a, b) => b.p - a.p) })).sort((a, b) => b.sum - a.sum);
  return { total: round2(total), n: Object.keys(bons).length, byCat };
}

// Bon-Fotos bleiben nur auf diesem Handy (IndexedDB): Bilder sind für den kostenlosen Firebase-Speicher zu groß.
const DB = 'einkaufsapp-bons';
function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fotos');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function saveBonPhoto(id: string, photo: Blob): Promise<void> {
  try {
    const small = await shrink(photo);
    const db = await openDb();
    await new Promise<void>((res, rej) => { const t = db.transaction('fotos', 'readwrite'); t.objectStore('fotos').put(small, id); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
  } catch { /* ohne Foto geht es auch */ }
}
export async function loadBonPhoto(id: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return await new Promise((res) => { const r = db.transaction('fotos').objectStore('fotos').get(id); r.onsuccess = () => res((r.result as Blob) ?? null); r.onerror = () => res(null); });
  } catch { return null; }
}
export async function deleteBonPhoto(id: string): Promise<void> {
  try { const db = await openDb(); db.transaction('fotos', 'readwrite').objectStore('fotos').delete(id); } catch { /* egal */ }
}
/** Auf höchstens 1400 px verkleinern, damit der Speicher auf dem Handy klein bleibt (ca. 200 KB je Bon). */
async function shrink(photo: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return photo;
  const bmp = await createImageBitmap(photo);
  const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((res) => c.toBlob((b) => res(b ?? photo), 'image/jpeg', 0.7));
}
