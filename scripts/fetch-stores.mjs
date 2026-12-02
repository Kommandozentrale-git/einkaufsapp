// Holt aus OpenStreetMap, welche Geschäfte es je Postleitzahl wirklich gibt (und die nächsten im Umkreis),
// und schreibt public/data/stores/<plz>.json. Damit schlägt die App z. B. keinen Lidl in Hofheim vor, wenn es dort keinen gibt.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ZIPS, normalizeChain, readRequests } from './fetch-offers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data', 'stores');
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const SHOPS = 'supermarket|discount|chemist|variety_store|department_store';
const RADIUS = 20000; // Umkreis für Geschäfte, die es im Ort selbst nicht gibt
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function overpass(q) {
  let last;
  for (let i = 0; i < SERVERS.length * 2; i++) {
    const url = SERVERS[i % SERVERS.length];
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'user-agent': 'einkaufsapp-geschaefte/1.0' }, signal: AbortSignal.timeout(100_000) });
      if (res.ok) return await res.json();
      last = new Error(`${url}: HTTP ${res.status}`);
    } catch (e) { last = e; }
    console.error('Overpass:', String(last?.message ?? last));
    await sleep(2000);
  }
  throw last;
}

function km(a, b) {
  const R = 6371, t = Math.PI / 180;
  const dLat = (b.lat - a.lat) * t, dLon = (b.lon - a.lon) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 10) / 10;
}

export function toStore(el) {
  const tg = el.tags ?? {};
  const raw = tg.brand || tg.name || '';
  if (!raw) return null;
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) return null;
  return {
    chain: normalizeChain(raw),
    name: tg.name || raw,
    street: [tg['addr:street'], tg['addr:housenumber']].filter(Boolean).join(' ') || undefined,
    city: tg['addr:city'] || undefined,
    postcode: tg['addr:postcode'] || undefined,
    lat, lon,
  };
}

/** Größter Ort im PLZ-Gebiet (Mittelpunkt) und alle Geschäfte darin bzw. im Umkreis. */
export async function storesFor(zip) {
  const sel = `nwr["shop"~"^(${SHOPS})$"]`;
  const first = await overpass(`[out:json][timeout:90];rel["boundary"="postal_code"]["postal_code"="${zip}"];map_to_area->.a;node["place"~"^(town|city|village)$"](area.a);out body;${sel}(area.a);out center tags;`);
  const rank = { city: 3, town: 2, village: 1 };
  const places = (first.elements ?? []).filter((e) => e.tags?.place).sort((a, b) => (rank[b.tags.place] - rank[a.tags.place]) || Number(b.tags.population ?? 0) - Number(a.tags.population ?? 0));
  const inside = { elements: (first.elements ?? []).filter((e) => e.tags?.shop) };
  const center = places[0] ? { lat: places[0].lat, lon: places[0].lon, name: places[0].tags.name } : null;
  if (!center || center.lat == null) throw new Error(`${zip}: kein Ort im PLZ-Gebiet gefunden`);
  await sleep(2000);
  const around = await overpass(`[out:json][timeout:120];${sel}(around:${RADIUS},${center.lat},${center.lon});out center tags;`);
  const insideIds = new Set((inside.elements ?? []).map((e) => e.type + e.id));
  const stores = [];
  for (const el of around.elements ?? []) {
    const s = toStore(el);
    if (!s) continue;
    stores.push({ ...s, inPlz: insideIds.has(el.type + el.id), km: km(center, s) });
  }
  for (const el of inside.elements ?? []) {
    if (stores.some((s) => s.lat === (el.lat ?? el.center?.lat) && s.lon === (el.lon ?? el.center?.lon))) continue;
    const s = toStore(el);
    if (s) stores.push({ ...s, inPlz: true, km: km(center, s) });
  }
  stores.sort((a, b) => a.km - b.km);
  return { plz: zip, town: center.name, updatedAt: new Date().toISOString(), stores };
}

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  const requests = await readRequests().catch(() => new Map());
  const zips = [...new Set([...DEFAULT_ZIPS, ...requests.keys()])];
  const onlyMissing = process.env.ONLY_NEW === '1';
  for (const zip of zips) {
    const file = path.join(OUT, `${zip}.json`);
    if (onlyMissing) { try { await fs.access(file); continue; } catch { /* fehlt noch */ } }
    try {
      const data = await storesFor(zip);
      if (!data.stores.length) { console.error(`${zip}: keine Geschäfte gefunden – alte Datei bleibt`); continue; }
      await fs.writeFile(file, JSON.stringify(data));
      const local = [...new Set(data.stores.filter((s) => s.inPlz).map((s) => s.chain))];
      console.log(`${zip} (${data.town}): im Ort ${local.join(', ') || 'keine'}; ${data.stores.length} im Umkreis`);
    } catch (e) { console.error(`${zip}: ${e.message} – alte Datei bleibt`); }
    await sleep(2000);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
