// Ordnet Angebote den Artikeln zu, rechnet Kosten und Ersparnis und findet die beste Geschäftskombination.
import type { Unit } from './parser';

export interface Offer {
  id: string;
  title: string;        // z. B. "Weihenstephan H-Milch 3,5 %"
  brand?: string;
  price: number;        // Preis pro Packung in Euro
  oldPrice?: number;    // "statt"-Preis, falls angegeben
  refPrice?: number;    // Grundpreis pro refUnit
  refUnit?: 'kg' | 'l' | 'Stk';
  packSize?: string;    // z. B. "1 l", "500 g"
  chain: string;        // z. B. "Lidl"
  from?: string;        // ISO-Datum
  to?: string;          // ISO-Datum
  image?: string;
  coupon?: boolean;     // gilt nur mit App, Karte oder Coupon
  couponHint?: string;
  terms?: string[];     // Suchbegriffe, über die das Angebot gefunden wurde
}

export interface Place { plz: string; name: string; active: boolean }

export interface StoreOffer extends Offer { place: string; store: string }

export interface Item {
  id: string;
  name: string;
  qty: number;
  unit: Unit;
  done: boolean;
  /** Fest gewähltes Produkt in einem bestimmten Geschäft (optional) */
  pick?: ItemPick | null;
}

export interface ItemPick { offerId: string; title: string; store: string; price: number }

/** Vom Haushalt eingetragene Normalpreise: Schlüssel = normalisierter Artikelname. */
export interface KnownPrice { name: string; price: number; unit: Unit }

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Grobe Grundform: entfernt typische Pluralendungen. */
export function stem(word: string): string {
  let w = normalize(word);
  for (const suf of ['en', 'er', 'n', 'e', 's']) {
    if (w.length > 4 && w.endsWith(suf)) {
      w = w.slice(0, -suf.length);
      break;
    }
  }
  return w;
}

export function priceKey(name: string): string {
  return stem(name.split(' ').slice(-1)[0] || name);
}

/**
 * Passt ein Angebot zu einem Artikel? Deutsche Komposita haben das Grundwort am Ende:
 * "Vollmilch" passt zu "Milch", "Milchschokolade" nicht.
 */
export function offerMatchesItem(offer: Offer, itemName: string): boolean {
  const words = normalize(itemName).split(' ').filter((w) => w.length >= 2);
  if (!words.length) return false;
  const last = words[words.length - 1];
  const heads = [...new Set([last, stem(last)])].filter((h) => h.length >= 3);
  const others = words.slice(0, -1).map(stem);
  const raw = normalize(`${offer.title}`).split(' ');
  const tokens = [...new Set([...raw, ...raw.map((t) => stem(t))])];
  // Der Markenname zählt nicht als Produkt: "Hof-Milch Raclette-Scheiben" ist keine Milch
  const brandWords = new Set(normalize(offer.brand ?? '').split(' ').filter(Boolean));
  const productRaw = raw.filter((t) => !brandWords.has(t));
  const productTokens = [...new Set([...productRaw, ...productRaw.map((t) => stem(t))])];
  const headHit = productTokens.some((t) => heads.some((h) => t.endsWith(h)));
  if (!headHit) return false;
  // Zusätzliche Wörter (z. B. "Bio" in "Bio Eier") sollen auch vorkommen
  return others.every((o) => tokens.some((t) => t.includes(o)));
}

const MASS: Record<string, { base: 'kg' | 'l'; factor: number }> = {
  kg: { base: 'kg', factor: 1 }, g: { base: 'kg', factor: 0.001 },
  l: { base: 'l', factor: 1 }, ml: { base: 'l', factor: 0.001 },
};

/** Kosten eines Artikels bei einem Angebot unter Berücksichtigung der Menge. */
export function costForOffer(item: Pick<Item, 'qty' | 'unit'>, offer: Offer): number {
  const m = MASS[item.unit];
  if (m && offer.refPrice && offer.refUnit === m.base) {
    return round2(offer.refPrice * item.qty * m.factor);
  }
  if (m) {
    // Menge in kg/l, aber nur Packungspreis bekannt: Packungsgröße auswerten
    const pack = parsePackSize(offer.packSize);
    if (pack && pack.base === m.base && pack.amount > 0) {
      const packs = Math.max(1, Math.ceil((item.qty * m.factor) / pack.amount - 1e-9));
      return round2(packs * offer.price);
    }
    return round2(offer.price);
  }
  // Stückzahl-Packungen ("10er Eier", "6 Stück"): 10 Eier = 1 Packung, nicht 10 Packungen.
  // Kleine Mengen (z. B. 2 Klopapier bei 8er-Packung) bleiben Packungen.
  const count = packCount(offer);
  if (item.unit === 'Stk' && count > 1 && item.qty >= count / 2) {
    return round2(Math.ceil(item.qty / count - 1e-9) * offer.price);
  }
  return round2(offer.price * item.qty);
}

export function packCount(offer: Pick<Offer, 'title' | 'packSize'>): number {
  const m = `${offer.packSize ?? ''} ${offer.title}`.toLowerCase().match(/(\d+)\s*(?:er\b|-?er-|stück|stk|st\.|st\b|x\b)/);
  const n = m ? parseInt(m[1], 10) : 0;
  return n > 1 && n <= 100 ? n : 0;
}

/** Normalpreis-Variante von costForOffer (statt-Preis). */
function regularCostForOffer(item: Pick<Item, 'qty' | 'unit'>, offer: Offer): number | null {
  if (!offer.oldPrice || offer.oldPrice <= offer.price) return null;
  const ratio = offer.oldPrice / offer.price;
  return round2(costForOffer(item, offer) * ratio);
}

export function parsePackSize(s?: string): { amount: number; base: 'kg' | 'l' } | null {
  if (!s) return null;
  const m = normalize(s).match(/(\d+(?: \d+)?)\s*(kg|g|l|ml)\b/);
  if (!m) return null;
  const amount = parseFloat(m[1].replace(' ', '.'));
  const u = MASS[m[2]];
  return { amount: amount * u.factor, base: u.base };
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface ItemAnalysis {
  item: Item;
  offers: StoreOffer[];             // passende Angebote, günstigste zuerst
  baseline: number | null;          // Normalpreis für die eingestellte Menge
  baselineSource: 'eigener Preis' | 'statt-Preis' | 'Angebotsdurchschnitt' | null;
  bestByStore: Map<string, { cost: number; offer: StoreOffer }>;
}

export function analyzeItem(item: Item, offers: StoreOffer[], known: Map<string, KnownPrice>): ItemAnalysis {
  const all = offers
    .filter((o) => offerMatchesItem(o, item.name))
    .map((o) => ({ o, cost: costForOffer(item, o) }))
    .sort((a, b) => a.cost - b.cost);
  // Fest gewähltes Produkt: nur dieses Angebot zählt (solange es gilt)
  const picked = item.pick ? all.filter(({ o }) => o.id === item.pick!.offerId && o.store === item.pick!.store) : [];
  const matches = picked.length ? picked : all;

  const bestByStore = new Map<string, { cost: number; offer: StoreOffer }>();
  for (const { o, cost } of matches) {
    if (!bestByStore.has(o.store)) bestByStore.set(o.store, { cost, offer: o });
  }

  let baseline: number | null = null;
  let baselineSource: ItemAnalysis['baselineSource'] = null;
  const kp = known.get(priceKey(item.name));
  if (kp) {
    baseline = round2(kp.price * convertQty(item.qty, item.unit, kp.unit));
    baselineSource = 'eigener Preis';
  } else {
    const regular = all.map(({ o }) => regularCostForOffer(item, o)).filter((x): x is number => x !== null);
    if (regular.length) {
      baseline = median(regular);
      baselineSource = 'statt-Preis';
    } else if (matches.length) {
      baseline = round2(Math.max(...all.map((m) => m.cost)));
      baselineSource = 'Angebotsdurchschnitt';
    }
  }
  if (baseline !== null && matches.length && baseline < matches[0].cost) baseline = matches[0].cost;
  return { item, offers: matches.map((m) => m.o), baseline, baselineSource, bestByStore };
}

/** Rechnet eine Menge in die Einheit des eingetragenen Preises um (soweit möglich). */
export function convertQty(qty: number, from: Unit, to: Unit): number {
  const a = MASS[from];
  const b = MASS[to];
  if (a && b && a.base === b.base) return (qty * a.factor) / b.factor;
  if (a && !b) return 1; // z. B. 500 g Hack, Preis pro Packung -> 1 Packung
  return qty;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return round2(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

export interface Plan {
  stores: string[];
  total: number;          // geschätzte Kosten aller Artikel mit bekanntem Preis
  savings: number;        // gegenüber Normalpreis
  assignment: Map<string, string | null>; // itemId -> Geschäft (null = egal wo)
}

export interface SavingsResult {
  analyses: ItemAnalysis[];
  plans: Plan[];                  // beste zuerst
  unpriced: Item[];               // Artikel ohne bekannten Preis
  baselineTotal: number;
  topItems: { item: Item; store: string; saving: number; cost: number; offer: StoreOffer }[];
  stores: string[];
}

function combinations<T>(arr: T[], k: number): T[][] {
  const out: T[][] = [];
  const rec = (start: number, acc: T[]) => {
    if (acc.length === k) { out.push([...acc]); return; }
    for (let i = start; i < arr.length; i++) { acc.push(arr[i]); rec(i + 1, acc); acc.pop(); }
  };
  rec(0, []);
  return out;
}

export function evaluatePlan(stores: string[], analyses: ItemAnalysis[]): Plan {
  let total = 0;
  let savings = 0;
  const assignment = new Map<string, string | null>();
  for (const a of analyses) {
    if (a.baseline === null) { assignment.set(a.item.id, null); continue; }
    let bestCost = a.baseline;
    let bestStore: string | null = null;
    for (const s of stores) {
      const b = a.bestByStore.get(s);
      // Bei Gleichstand trotzdem dem Geschäft mit Angebot zuordnen: dort ist der Preis sicher bekannt
      if (b && (b.cost < bestCost || (bestStore === null && b.cost <= bestCost))) { bestCost = b.cost; bestStore = s; }
    }
    total += bestCost;
    savings += a.baseline - bestCost;
    assignment.set(a.item.id, bestStore);
  }
  return { stores, total: round2(total), savings: round2(savings), assignment };
}

export function computeSavings(
  items: Item[],
  offers: StoreOffer[],
  known: Map<string, KnownPrice>,
  maxStores = 2,
): SavingsResult {
  const open = items.filter((i) => !i.done);
  const analyses = open.map((i) => analyzeItem(i, offers, known));
  const unpriced = analyses.filter((a) => a.baseline === null).map((a) => a.item);
  const baselineTotal = round2(analyses.reduce((s, a) => s + (a.baseline ?? 0), 0));

  // Nur Geschäfte betrachten, die mindestens ein passendes Angebot haben, nach Nutzen sortiert
  const usefulness = new Map<string, number>();
  for (const a of analyses) {
    if (a.baseline === null) continue;
    for (const [s, b] of a.bestByStore) usefulness.set(s, (usefulness.get(s) ?? 0) + Math.max(0, a.baseline - b.cost));
  }
  const stores = [...usefulness.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s).slice(0, 14);

  const plans: Plan[] = [];
  for (let k = 1; k <= Math.min(maxStores, stores.length); k++) {
    for (const combo of combinations(stores, k)) plans.push(evaluatePlan(combo, analyses));
  }
  // Pläne, in denen ein Geschäft nichts beiträgt, sind überflüssig
  const useful = plans.filter((p) => p.stores.every((s) => [...p.assignment.values()].includes(s)));
  useful.sort((a, b) => a.total - b.total || a.stores.length - b.stores.length);

  const topItems = analyses
    .filter((a) => a.baseline !== null && a.offers.length)
    .map((a) => {
      const best = [...a.bestByStore.entries()].sort((x, y) => x[1].cost - y[1].cost)[0];
      return { item: a.item, store: best[0], cost: best[1].cost, offer: best[1].offer, saving: round2((a.baseline ?? 0) - best[1].cost) };
    })
    .filter((x) => x.saving > 0)
    .sort((a, b) => b.saving - a.saving);

  return { analyses, plans: useful, unpriced, baselineTotal, topItems, stores };
}

export function storeName(chain: string, place: string): string {
  return `${chain} ${place}`;
}

export function isOfferValid(o: Offer, today = new Date()): boolean {
  const d = today.toISOString().slice(0, 10);
  if (o.to && o.to.slice(0, 10) < d) return false;
  return true;
}

export function euro(n: number): string {
  return n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}
