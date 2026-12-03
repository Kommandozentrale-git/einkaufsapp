// Ordnet Angebote den Artikeln zu, rechnet Kosten und Ersparnis und findet die beste Geschäftskombination.
import type { Unit } from './parser';
import { categorize, isItemWord } from './categories';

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
  /** Sorte oder Marke, z. B. "Schwein" oder "jung, am Stück" */
  note?: string;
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
/** Packungsgröße aus Preis und Grundpreis: 3,99 € bei 15,96 €/kg = 250 g. Die Quelle liefert sonst nur "1 kg" (die Bezugsgröße). */
export function packFromRef(price: number, refPrice?: number, refUnit?: 'kg' | 'l'): string | undefined {
  if (!refPrice || !refUnit || refPrice <= 0) return undefined;
  const amount = price / refPrice; // in kg bzw. l
  if (!Number.isFinite(amount) || amount <= 0 || amount > 50) return undefined;
  const small = refUnit === 'kg' ? 'g' : 'ml';
  if (amount < 1) {
    const v = amount * 1000;
    const r = v >= 100 ? Math.round(v / 5) * 5 : Math.round(v);
    return `${r} ${small}`;
  }
  const r = Math.round(amount * 100) / 100;
  return `${String(r).replace('.', ',')} ${refUnit}`;
}

/** Angebot aufbereiten: falsche Packungsangabe "1 kg"/"1 l" durch die echte ersetzen. */
export function fixOffer<T extends Offer>(o: T): T {
  // Platzhalter der Quelle für „keine Marke“ nie anzeigen
  if (/thisisnobrand/i.test(o.title) || /thisisnobrand/i.test(o.brand ?? '')) {
    o = { ...o, title: o.title.replace(/thisisnobrand\d*\s*/gi, '').trim(), brand: /thisisnobrand/i.test(o.brand ?? '') ? undefined : o.brand };
  }
  if (o.refPrice && o.refUnit && (!o.packSize || /^1 (kg|l)$/i.test(o.packSize))) {
    const p = o.refUnit === 'kg' || o.refUnit === 'l' ? packFromRef(o.price, o.refPrice, o.refUnit) : undefined;
    if (p) return { ...o, packSize: p };
  }
  if (o.packSize && /^1 stk$/i.test(o.packSize)) return { ...o, packSize: undefined };
  return o;
}

/** Wörter, die nichts über die Produktart sagen ("Original", "Classic" …). */
export const FILLER_WORDS = new Set(['original', 'classic', 'klassik', 'klassisch', 'natur', 'naturell', 'zero', 'light', 'extra', 'fein', 'frisch', 'premium', 'taste', 'sorte', 'mild', 'neu', 'new', 'family', 'familie', 'pack', 'packung', 'mini', 'maxi', 'gross', 'klein', 'beste', 'deluxe', 'gold', 'traditionell', 'hausmacher', 'art', 'nach', 'mit', 'und', 'ohne', 'der', 'die', 'das', 'von', 'company', 'gmbh', 'markenqualitaet', 'qualitaet', 'feinste', 'selection', 'edition', 'limited', 'style', 'pur']);

/** Andere Namen für dieselbe Sache, wie sie in Prospekten stehen. */
const SYNONYMS: Record<string, string[]> = {
  klopapier: ['toilettenpapier'], toilettenpapier: ['klopapier'],
  kaffee: ['nescaf', 'nescafe'],
  kuechenrolle: ['kuechentuecher', 'kuechenrollen', 'kuechenpapier'], kuechenpapier: ['kuechentuecher', 'kuechenrolle'],
  zahnpasta: ['zahncreme'], zahncreme: ['zahnpasta'],
  haehnchenbrust: ['haehnchenbrustfilet'], haehnchen: ['haehnchenbrustfilet', 'haehnchenschenkel'],
  hackfleisch: ['hack'], hack: ['hackfleisch'],
  spuelmaschinentabs: ['geschirrreiniger', 'spuelmaschinentabs'], tabs: ['geschirrreiniger'],
  semmeln: ['broetchen'], broetchen: ['semmeln'],
  limo: ['limonade'], sprudel: ['mineralwasser'], mineralwasser: ['wasser'],
};

/** Wörter im Angebot, die eine ganz andere Art Produkt anzeigen (Geräte, Babynahrung …), außer der Artikel nennt sie selbst. */
const KIND_WORDS = new Set(['feuchtes', 'kuehltonne', 'zahnbuerste', 'toaster', 'kocher', 'maschine', 'spender', 'halter', 'milupa', 'hipp', 'bebivita', 'alete', 'knusperkringel', 'quetschie', 'gutschein', 'kalender', 'tasse', 'becher-set', 'dekoration', 'deko', 'schoko', 'krokant', 'brezel', 'praline', 'riegel', 'keks', 'gebaeck', 'spekulatius', 'lebkuchen', 'marzipan', 'muellermilch', 'milka', 'laugenstange', 'balls', 'destilliert', 'mizellen', 'shake', 'likoer', 'socke', 'gratin', 'auflauf', 'herzogin', 'kroketten', 'roesti', 'puffer', 'pueree', 'gnocchi', 'wedges', 'sauce', 'sosse', 'suppe', 'dessert', 'pizza']);

/** Vorsilben bzw. Wörter, die aus dem Grundwort etwas anderes machen. */
const OTHER_THING = new Set(['butter', 'wachtel', 'lauch', 'kau', 'hunde', 'katzen', 'kokos', 'mandel', 'hafer', 'soja', 'reis', 'kondens', 'sonnen', 'creme', 'kraeuter', 'knoblauch', 'tomatenmark', 'trink', 'leber', 'kinder', 'baby', 'brat', 'toaster', 'zahn', 'gesichts', 'handwasch', 'koerper', 'duft', 'wein', 'essig', 'eis', 'puder', 'gelier', 'kandis', 'apfel', 'speise', 'fleisch', 'gemuese', 'nudel', 'senf', 'paprika']);

/** Namen von Geschäften: sind keine Artikel (z. B. versehentlich gesprochenes "Norma"). */
export const CHAIN_WORDS = new Set(['aldi', 'lidl', 'rewe', 'edeka', 'netto', 'penny', 'kaufland', 'norma', 'globus', 'rossmann', 'dm', 'mueller', 'marktkauf', 'tegut', 'ecenter']);

export function offerMatchesItem(offer: Offer, itemName: string): boolean {
  // „Schoko“ allein meint Schokolade, nicht Schoko-Pudding oder Schoko-Croissant
  const words = normalize(itemName).split(' ').filter((w) => w.length >= 2 && !FILLER_WORDS.has(w)).map((w) => (w === 'schoko' ? 'schokolade' : w));
  if (!words.length) return false;
  const last = words[words.length - 1];
  const heads = [...new Set([last, stem(last), ...(SYNONYMS[last] ?? [])])].filter((h) => h.length >= 3);
  const others = words.slice(0, -1).map(stem);
  const raw = normalize(`${offer.title}`).split(' ');
  const tokens = [...new Set([...raw, ...raw.map((t) => stem(t))])];
  // Der Markenname zählt nicht als Produkt: "Hof-Milch Raclette-Scheiben" ist keine Milch
  const brandWords = new Set(normalize(offer.brand ?? '').split(' ').filter(Boolean));
  // „Puffreis mit Schokolade“ ist Puffreis: was nach „mit“/„in“ kommt, ist nur Zutat
  const cut = raw.findIndex((t, i) => i > 0 && (t === 'mit' || t === 'in'));
  const productRaw = (cut > 0 ? raw.slice(0, cut) : raw).filter((t) => !brandWords.has(t));
  const productTokens = [...new Set([...productRaw, ...productRaw.map((t) => stem(t))])];
  // Genau das Wort (auch Mehrzahl) oder ein zusammengesetztes Wort, das dieselbe Sache ist ("Vollmilch" ja, "Buttermilch" nein)
  // Mehrzahl ja ("Tomaten"), aber kein "Toaster" für "Toast"
  const plural = (t: string) => t.replace(/(en|n|e|s)$/, '');
  // "Eier-Spätzle": das Wort vor dem Bindestrich ist nur Beiwort
  const titleLow = offer.title.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  const isPrefixPart = (t: string) => new RegExp(`(^|[^a-z])${t}-[a-z]`).test(titleLow);
  if ([...KIND_WORDS].some((k) => titleLow.includes(k) && !normalize(itemName).includes(k))) return false;
  const exactHit = productRaw.some((t) => !isPrefixPart(t) && heads.some((h) => t === h || plural(t) === h || plural(t) === plural(h)));
  let headHit = exactHit;
  // Marke ist zugleich die Produktart ("Coca-Cola Original Taste" ist Cola), solange kein anderes Produktwort dabei ist
  // (auch nicht als Wortende: „Hof-Milch Käsescheiben“ ist Käse)
  const hasOtherItem = (t: string) => { if (isItemWord(t)) return true; for (let j = 4; j < t.length - 2; j++) if (isItemWord(t.slice(0, j))) return true; return false; };
  if (!headHit && raw.some((t) => heads.includes(t) && !isPrefixPart(t)) && productRaw.filter((t) => t.length >= 4 && !FILLER_WORDS.has(t)).length <= 1 && !productRaw.some((t) => t.length >= 4 && hasOtherItem(t))) headHit = true;
  if (!headHit) {
    const comp = productRaw.filter((t) => heads.some((h) => t.endsWith(h) && t.length > h.length));
    headHit = comp.some((t) => {
      const h = heads.find((x) => t.endsWith(x))!;
      const prefix = t.slice(0, t.length - h.length);
      if (OTHER_THING.has(prefix) || OTHER_THING.has(t)) return false;
      return true;
    });
    // Zusammengesetztes Wort: Warengruppe muss passen ("Lauchzwiebeln" ist Gemüse, "Kauwürstchen" Tierbedarf)
    if (headHit) {
      const ci = categorize(itemName).id, co = categorize(offer.title).id;
      if (ci !== co && co !== 'sonstiges') headHit = false;
    }
  }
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
  if (m) {
    const pk = parsePackSize(offer.packSize);
    // Theke (Preis je 100 g) oder lose Ware je kg/l: anteilig. Sonst nur ganze Packungen (500 g aus einer 1,2-kg-Packung gibt es nicht).
    const loose = !pk || pk.base !== m.base || pk.amount <= 0.1 || (pk.amount === 1 && !!offer.refPrice && Math.abs(offer.refPrice - offer.price) < 0.01);
    if (loose && offer.refPrice && offer.refUnit === m.base) return round2(offer.refPrice * item.qty * m.factor);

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

/** Oberbegriffe: ohne Sorte kein Angebot raten (sonst wird aus „Fleisch“ irgendein Hackfleisch für 0,99 €). */
const GENERIC_ITEMS = new Set(['fleisch', 'obst', 'gemuese', 'getraenke', 'lebensmittel', 'suesses', 'suessigkeiten', 'snacks', 'drogerie']);
export function isGenericItem(name: string): boolean { return GENERIC_ITEMS.has(normalize(name)); }

/** Passende Angebote für einen Artikel; die eingetragene Sorte grenzt ein, wenn es dazu Treffer gibt. */
export function matchesForItem<T extends Offer>(item: Pick<Item, 'name' | 'note'>, offers: T[]): T[] {
  const note = (item.note ?? '').trim();
  if (isGenericItem(item.name)) {
    if (!note) return [];
    // „Fleisch“ mit Sorte „Hackfleisch“ oder „Schwein“: nach der Sorte suchen, aber nur Fleisch-Angebote
    const bySort = offers.filter((o) => offerMatchesItem(o, note));
    if (bySort.length) return bySort;
  }
  const all = offers.filter((o) => offerMatchesItem(o, item.name));
  // Notiz grenzt ein („ja! · Extra löslicher Kaffee“ → löslich). Wörter des Artikels selbst zählen dabei nicht.
  const own = new Set(normalize(item.name).split(' '));
  const words = normalize(note).split(' ').filter((w) => w.length >= 3 && !/\d/.test(w) && !FILLER_WORDS.has(w) && !NOTE_NOISE.has(w) && !own.has(w));
  if (!words.length) return all;
  const stem = (w: string) => w.replace(/(er|es|en|em|e|n|s)$/, '');
  const fit = all.filter((o) => { const t = normalize(`${o.title} ${o.brand ?? ''}`).replace(/ /g, ''); return words.some((w) => t.includes(stem(w)) || !!KIND_ALTS[stem(w)]?.test(t)); });
  if (fit.length) return fit;
  // Bei einer echten Sorte (löslich, Pads, Bohnen …) lieber nichts als etwas Unpassendes
  return words.some((w) => STRICT_KIND.test(w)) ? [] : all;
}

/** Sorten, die im Prospekt oft anders heißen: Nescafé Classic ist löslicher Kaffee, auch ohne das Wort „löslich“ */
const KIND_ALTS: Record<string, RegExp> = {
  loeslich: /instant|nescafe?(?!dolce)\w*(classic|gold|crema)|kroenungloeslich|kaffeesticks/,
  instant: /loeslich|nescafe?(?!dolce)\w*(classic|gold|crema)/,
  pad: /pads|senseo/,
  kapsel: /kapseln|dolcegusto|nespresso|tassimo|cafissimo/,
};

const NOTE_NOISE = new Set(['eigenmarke', 'extra', 'original', 'classic', 'klassisch', 'neu', 'packung', 'stueck']);
const STRICT_KIND = /^(loeslich|instant|pad|pads|kapsel|bohne|ganze|gemahlen|laktosefrei|alkoholfrei|zero|light|entkoffeiniert|vegan|glutenfrei)/;

export function analyzeItem(item: Item, offers: StoreOffer[], known: Map<string, KnownPrice>): ItemAnalysis {
  const all = matchesForItem(item, offers)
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
    // Ersparnis nur gegen den statt-Preis desselben Angebots (bzw. der günstigsten passenden), nie gegen fremde Produkte
    const own = matches.length ? regularCostForOffer(item, matches[0].o) : null;
    if (own !== null) {
      baseline = own;
      baselineSource = 'statt-Preis';
    } else if (matches.length) {
      // Kein Normalpreis für genau dieses Produkt bekannt: Preis zählt für die Summe, aber keine erfundene Ersparnis
      baseline = matches[0].cost;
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

/** Ersparnis für einen Artikel mit genau diesem Angebot: gegen euren eigenen Normalpreis, sonst gegen den statt-Preis dieses Angebots. */
export function itemSaving(a: ItemAnalysis, offer: StoreOffer, cost: number): number {
  if (a.baselineSource === 'eigener Preis' && a.baseline !== null) return round2(Math.max(0, a.baseline - cost));
  const reg = regularCostForOffer(a.item, offer);
  return reg === null ? 0 : round2(Math.max(0, reg - cost));
}

export function evaluatePlan(stores: string[], analyses: ItemAnalysis[]): Plan {
  let total = 0;
  let savings = 0;
  const assignment = new Map<string, string | null>();
  for (const a of analyses) {
    let best: { cost: number; offer: StoreOffer } | null = null;
    let bestStore: string | null = null;
    for (const s of stores) {
      const b = a.bestByStore.get(s);
      if (b && (!best || b.cost < best.cost)) { best = b; bestStore = s; }
    }
    if (!best || !bestStore) {
      // In diesen Geschäften kein Angebot: nur mit eigenem Preis in die Summe, nie mit geschätztem Normalpreis
      assignment.set(a.item.id, null);
      if (a.baselineSource === 'eigener Preis' && a.baseline !== null) total += a.baseline;
      continue;
    }
    // Eigener Normalpreis günstiger als das Angebot: dann zählt der eigene Preis, ohne Ersparnis
    if (a.baselineSource === 'eigener Preis' && a.baseline !== null && a.baseline < best.cost) { total += a.baseline; assignment.set(a.item.id, null); continue; }
    total += best.cost;
    savings += itemSaving(a, best.offer, best.cost);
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
    for (const [s, b] of a.bestByStore) usefulness.set(s, (usefulness.get(s) ?? 0) + 0.5 + itemSaving(a, b.offer, b.cost));
  }
  const stores = [...usefulness.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s).slice(0, 14);

  const plans: Plan[] = [];
  for (let k = 1; k <= Math.min(maxStores, stores.length); k++) {
    for (const combo of combinations(stores, k)) plans.push(evaluatePlan(combo, analyses));
  }
  // Pläne, in denen ein Geschäft nichts beiträgt, sind überflüssig
  const useful = plans.filter((p) => p.stores.every((s) => [...p.assignment.values()].includes(s)));
  const covered = (p: Plan) => [...p.assignment.values()].filter(Boolean).length;
  // Möglichst viel von der Liste bekommen, dann am wenigsten bezahlen (statt-Preise nennt nicht jeder Prospekt, daher nicht nach Ersparnis)
  useful.sort((a, b) => covered(b) - covered(a) || a.total - b.total || b.savings - a.savings || a.stores.length - b.stores.length);
  // Gleiche Kette in zwei Orten mit gleichem Ergebnis nur einmal zeigen (der erste Ort zählt)
  const chainOf = new Map(offers.map((o) => [o.store, o.chain]));
  const seen = new Set<string>();
  const distinct = useful.filter((p) => {
    const key = p.stores.map((s) => chainOf.get(s) ?? s).sort().join('+') + '|' + p.total + '|' + p.savings;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const topItems = analyses
    .filter((a) => a.baseline !== null && a.offers.length)
    .map((a) => {
      const best = [...a.bestByStore.entries()].sort((x, y) => x[1].cost - y[1].cost)[0];
      // Größte echte Ersparnis dieses Artikels (statt-Preis des jeweiligen Angebots)
      const top = [...a.bestByStore.entries()].map(([st, b]) => ({ st, b, sv: itemSaving(a, b.offer, b.cost) })).sort((x, y) => y.sv - x.sv)[0];
      return { item: a.item, store: top ? top.st : best[0], cost: top ? top.b.cost : best[1].cost, offer: top ? top.b.offer : best[1].offer, saving: top ? top.sv : 0 };
    })
    .filter((x) => x.saving > 0)
    .sort((a, b) => b.saving - a.saving);

  return { analyses, plans: distinct, unpriced, baselineTotal, topItems, stores };
}

export function storeName(chain: string, place: string): string {
  return `${chain} ${place}`;
}

export function isOfferValid(o: Offer, today = new Date()): boolean {
  const d = today.toISOString().slice(0, 10);
  if (o.to && o.to.slice(0, 10) < d) return false;
  if (o.from && o.from.slice(0, 10) > d) return false; // beginnt erst später
  return true;
}

/** Beginnt in den nächsten Tagen (nicht heute)? */
export function isOfferUpcoming(o: Offer, today = new Date(), days = 7): boolean {
  const d = today.toISOString().slice(0, 10);
  const until = new Date(today.getTime() + days * 86400000).toISOString().slice(0, 10);
  const f = o.from?.slice(0, 10);
  return !!f && f > d && f <= until;
}

export function euro(n: number): string {
  return n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}
