// Holt aktuelle Prospekt-Angebote je Postleitzahl und schreibt sie nach public/data/offers/<plz>.json.
// Läuft täglich und auf Abruf als GitHub Action. Quelle: Marktguru (keine offizielle Schnittstelle).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data', 'offers');
export const DEFAULT_ZIPS = ['97461', '97437'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MAX_TERMS = Number(process.env.MAX_TERMS ?? 260);
const ONLY_NEW = process.env.ONLY_NEW === '1'; // nur Orte ohne Datei oder mit neuen Begriffen

export const CATALOG = [
  'milch', 'butter', 'käse', 'joghurt', 'quark', 'sahne', 'eier', 'margarine', 'frischkäse', 'mozzarella', 'schmand', 'pudding',
  'brot', 'brötchen', 'toast', 'mehl', 'zucker', 'nudeln', 'reis', 'kartoffeln', 'haferflocken', 'müsli', 'cornflakes',
  'kaffee', 'tee', 'kakao', 'wasser', 'mineralwasser', 'saft', 'orangensaft', 'apfelsaft', 'cola', 'limonade', 'bier', 'wein', 'sekt', 'energy drink',
  'äpfel', 'bananen', 'orangen', 'mandarinen', 'trauben', 'erdbeeren', 'birnen', 'zitronen', 'tomaten', 'gurke', 'paprika', 'zwiebeln', 'knoblauch',
  'karotten', 'salat', 'brokkoli', 'blumenkohl', 'zucchini', 'champignons', 'avocado', 'kiwi', 'heidelbeeren', 'himbeeren', 'mais', 'spinat',
  'hackfleisch', 'hähnchen', 'hähnchenbrust', 'schnitzel', 'bratwurst', 'würstchen', 'wiener', 'schinken', 'salami', 'aufschnitt', 'speck',
  'steak', 'rinderhack', 'lachs', 'fisch', 'thunfisch', 'garnelen', 'fischstäbchen', 'leberkäse',
  'pizza', 'tiefkühlpizza', 'pommes', 'eis', 'gemüse', 'tiefkühlgemüse', 'spätzle', 'maultaschen', 'gnocchi', 'lasagne',
  'ketchup', 'mayonnaise', 'senf', 'öl', 'olivenöl', 'sonnenblumenöl', 'essig', 'salz', 'pfeffer', 'gewürze', 'brühe', 'soße', 'pesto', 'tomatensoße', 'passierte tomaten',
  'marmelade', 'honig', 'nutella', 'nuss-nougat-creme', 'erdnussbutter',
  'schokolade', 'chips', 'kekse', 'gummibärchen', 'nüsse', 'riegel', 'kuchen', 'waffeln', 'salzstangen', 'popcorn',
  'toilettenpapier', 'klopapier', 'küchenrolle', 'taschentücher', 'spülmittel', 'waschmittel', 'weichspüler', 'spülmaschinentabs', 'müllbeutel', 'allzweckreiniger',
  'zahnpasta', 'zahnbürste', 'shampoo', 'duschgel', 'deo', 'seife', 'creme', 'rasierer', 'windeln', 'feuchttücher', 'katzenfutter', 'hundefutter',
  'konserven', 'bohnen', 'linsen', 'kichererbsen', 'suppe', 'ravioli', 'backpulver', 'hefe', 'vanillezucker', 'kondensmilch', 'hafermilch', 'tofu',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getKeys() {
  const res = await fetch('https://www.marktguru.de/', { headers: { 'user-agent': UA, 'accept-language': 'de-DE' } });
  if (!res.ok) throw new Error(`Marktguru Startseite: HTTP ${res.status}`);
  const html = await res.text();
  for (const m of html.matchAll(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      const c = j?.config ?? j;
      if (c?.apiKey && c?.clientKey) return { apiKey: c.apiKey, clientKey: c.clientKey };
    } catch { /* nächstes Skript */ }
  }
  const a = html.match(/"apiKey"\s*:\s*"([^"]+)"/);
  const c = html.match(/"clientKey"\s*:\s*"([^"]+)"/);
  if (a && c) return { apiKey: a[1], clientKey: c[1] };
  throw new Error('Marktguru-Schlüssel nicht gefunden – die Seite hat sich vermutlich geändert.');
}

const COUPON_RE = /(nur mit|mit der|mit app|app-preis|app preis|coupon|kupon|lidl plus|kaufland card|payback|rewe bonus|deutschlandcard|netto app|penny app|k-card|kundenkarte|mit karte)/i;

export function mapOffer(r, term) {
  const advertiser = r.advertisers?.[0]?.name ?? r.retailer?.name;
  const price = Number(r.price);
  if (!advertiser || !Number.isFinite(price) || price <= 0) return null;
  const brandRaw = r.brand?.name ?? r.product?.brand?.name ?? '';
  const brand = /thisisnobrand/i.test(brandRaw) ? '' : brandRaw; // Platzhalter der Quelle für „keine Marke“
  const product = r.product?.name ?? '';
  const title = [brand, product].filter(Boolean).join(' ').trim() || (r.description ?? '').split('\n')[0].slice(0, 80);
  const unitName = String(r.unit?.shortName ?? r.unit?.name ?? '').toLowerCase();
  const refUnit = unitName.startsWith('kg') || unitName === 'kilogramm' ? 'kg' : unitName.startsWith('l') ? 'l' : undefined;
  const refPrice = Number(r.referencePrice);
  const vd = r.validityDates?.[0] ?? {};
  const text = `${r.description ?? ''} ${r.requiresLoyalityMembership ? 'kundenkarte' : ''} ${r.requiresLoyaltyMembership ? 'kundenkarte' : ''}`;
  const couponMatch = text.match(COUPON_RE);
  // Die Quelle nennt bei "quantity" meist die Bezugsgröße (1 kg), nicht die Packung: aus Preis/Grundpreis ausrechnen
  const amount = refUnit && refPrice > 0 ? price / refPrice : 0;
  const quantity = amount > 0 && amount <= 50
    ? (amount < 1 ? `${Math.round(amount * 1000 / (amount >= 0.1 ? 5 : 1)) * (amount >= 0.1 ? 5 : 1)} ${refUnit === 'kg' ? 'g' : 'ml'}` : `${String(Math.round(amount * 100) / 100).replace('.', ',')} ${refUnit}`)
    : (r.quantity > 1 && unitName ? `${r.quantity} ${unitName}` : undefined);
  return {
    id: String(r.id),
    title,
    brand: brand || undefined,
    price: Math.round(price * 100) / 100,
    oldPrice: Number(r.oldPrice) > price ? Math.round(Number(r.oldPrice) * 100) / 100 : undefined,
    refPrice: refUnit && refPrice > 0 ? Math.round(refPrice * 100) / 100 : undefined,
    refUnit,
    packSize: quantity,
    chain: normalizeChain(advertiser),
    from: vd.from ? berlinDay(vd.from) : undefined,
    // Ende: letzter Tag steht bereits richtig vorn (…T22:59:59Z bzw. …T23:59Z)
    to: vd.to ? String(vd.to).slice(0, 10) : undefined,
    image: r.id ? `https://mg2de.b-cdn.net/api/v1/offers/${r.id}/images/default/0/small.webp` : undefined,
    coupon: couponMatch ? true : undefined,
    couponHint: couponMatch ? couponHint(text, advertiser) : undefined,
    terms: [term],
  };
}

/** Marktguru liefert Zeitpunkte in UTC („2026-11-29T23:00:00Z“ = Montag 0 Uhr in Deutschland).
 *  Nur die ersten 10 Zeichen zu nehmen ergab einen Tag zu früh (Angebote „ab Sonntag“). */
export function berlinDay(v) {
  const s = String(v);
  if (!/T\d/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (isNaN(d)) return s.slice(0, 10);
  return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
}

function couponHint(match, chain) {
  const m = match.toLowerCase();
  if (m.includes('lidl plus')) return 'nur mit Lidl Plus';
  if (m.includes('kaufland card') || m.includes('k-card')) return 'nur mit Kaufland Card';
  if (m.includes('payback')) return 'mit Payback';
  if (m.includes('rewe bonus')) return 'mit Rewe Bonus';
  if (m.includes('deutschlandcard')) return 'mit DeutschlandCard';
  if (/\bapp\b|app-preis/.test(m)) return `nur mit ${normalizeChain(chain)}-App`;
  return 'nur mit App/Karte';
}

export function normalizeChain(n) {
  const s = String(n).trim();
  const map = [[/^edeka/i, 'Edeka'], [/^e center|^e-center/i, 'E center'], [/^rewe/i, 'Rewe'], [/^lidl/i, 'Lidl'], [/^aldi s/i, 'Aldi Süd'], [/^aldi n/i, 'Aldi Nord'],
    [/^kaufland/i, 'Kaufland'], [/^netto marken/i, 'Netto'], [/^netto/i, 'Netto'], [/^penny/i, 'Penny'], [/^norma/i, 'Norma'], [/^globus/i, 'Globus'], [/^dm/i, 'dm'], [/^rossmann/i, 'Rossmann'], [/^müller/i, 'Müller']];
  for (const [re, v] of map) if (re.test(s)) return v;
  return s;
}

async function search(keys, zip, term) {
  const url = new URL('https://api.marktguru.de/api/v1/offers/search');
  url.search = new URLSearchParams({ as: 'web', limit: '60', offset: '0', q: term, zipCode: zip }).toString();
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { 'x-apikey': keys.apiKey, 'x-clientkey': keys.clientKey, 'user-agent': UA, accept: 'application/json' } });
    if (res.ok) return (await res.json()).results ?? [];
    if (res.status === 429 || res.status >= 500) { await sleep(2000 * (attempt + 1)); continue; }
    throw new Error(`Suche "${term}" (${zip}): HTTP ${res.status}`);
  }
  return [];
}

export async function readRequests() {
  let projectId = null;
  try {
    const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'src/lib/firebase-config.json'), 'utf8'));
    projectId = cfg?.projectId ?? null;
  } catch { /* keine Konfiguration */ }
  if (!projectId) return new Map();
  const out = new Map();
  let pageToken = '';
  do {
    const u = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/offerRequests?pageSize=300${pageToken ? `&pageToken=${pageToken}` : ''}`;
    const res = await fetch(u);
    if (!res.ok) { console.warn(`Ortsanfragen nicht lesbar: HTTP ${res.status}`); break; }
    const j = await res.json();
    for (const d of j.documents ?? []) {
      const plz = d.fields?.plz?.stringValue;
      const terms = (d.fields?.terms?.arrayValue?.values ?? []).map((v) => v.stringValue).filter(Boolean);
      if (plz && /^\d{5}$/.test(plz)) out.set(plz, terms);
    }
    pageToken = j.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

async function readExisting(zip) {
  try { return JSON.parse(await fs.readFile(path.join(OUT, `${zip}.json`), 'utf8')); } catch { return null; }
}

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  const requests = await readRequests();
  const zips = [...new Set([...DEFAULT_ZIPS, ...requests.keys()])];
  const keys = await getKeys();
  let failures = 0;
  for (const zip of zips) {
    const extra = (requests.get(zip) ?? []).map((t) => t.toLowerCase().trim()).filter((t) => t.length >= 2 && t.length <= 40);
    const existing = await readExisting(zip);
    const terms = [...new Set([...CATALOG, ...extra])].slice(0, MAX_TERMS);
    if (ONLY_NEW && existing) {
      const known = new Set(existing.terms ?? []);
      const missing = terms.filter((t) => !known.has(t));
      // Dateien mit altem Datumsfehler (ohne dates: 'berlin') einmal komplett neu holen
      if (!missing.length && existing.dates === 'berlin') continue;
    }
    const byId = new Map();
    let ok = 0;
    for (const term of terms) {
      try {
        const results = await search(keys, zip, term);
        for (const r of results) {
          const o = mapOffer(r, term);
          if (!o) continue;
          const prev = byId.get(o.id);
          if (prev) prev.terms = [...new Set([...prev.terms, term])]; else byId.set(o.id, o);
        }
        ok++;
      } catch (e) {
        console.warn(String(e.message ?? e));
      }
      await sleep(250);
    }
    if (ok < terms.length * 0.5) {
      failures++;
      console.error(`${zip}: nur ${ok}/${terms.length} Suchen erfolgreich – alte Datei bleibt.`);
      continue;
    }
    const today = new Date().toISOString().slice(0, 10);
    const offers = [...byId.values()].filter((o) => !o.to || o.to >= today);
    await fs.writeFile(path.join(OUT, `${zip}.json`), JSON.stringify({ plz: zip, updatedAt: new Date().toISOString(), dates: 'berlin', terms, offers }));
    console.log(`${zip}: ${offers.length} Angebote aus ${ok} Suchen`);
  }
  if (failures === zips.length) process.exit(1);
}

/** Schnellprüfung der Quelle: ein Suchbegriff je Ort, nichts wird gespeichert. */
async function probe() {
  const keys = await getKeys();
  console.log('Schlüssel gefunden');
  let total = 0;
  for (const zip of DEFAULT_ZIPS) {
    for (const term of ['milch', 'butter', 'kaffee']) {
      const offers = (await search(keys, zip, term)).map((r) => mapOffer(r, term)).filter(Boolean);
      total += offers.length;
      console.log(`${zip} "${term}": ${offers.length} Angebote` + (offers[0] ? ` – z. B. ${offers[0].chain}: ${offers[0].title} ${offers[0].price} €${offers[0].packSize ? ` (${offers[0].packSize})` : ''}` : ''));
      await sleep(300);
    }
  }
  if (!total) { console.error('Keine Angebote gefunden'); process.exit(1); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  (process.env.PROBE === '1' ? probe() : main()).catch((e) => { console.error(e); process.exit(1); });
}
