// Merkt sich auf diesem Gerät, in welchen Haushalten man schon war (nur Name und Code),
// damit man nach Abmelden, Versionswechsel oder neuem Code mit einem Tipp zurückkommt.
// Außerdem: Liste aus dem früheren Vorschau-Modus finden, um sie in den echten Haushalt zu übernehmen.
import type { Unit } from './parser';

const KEY = 'einkaufsapp-haushalte';
export interface KnownHousehold { code: string; name: string; at: number }

export function knownHouseholds(): KnownHousehold[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as KnownHousehold[]).filter((h) => h && /^[A-Z0-9]{6,20}$/.test(h.code)).sort((a, b) => b.at - a.at).slice(0, 3); } catch { return []; }
}
export function rememberHousehold(code: string, name: string) {
  if (!code) return;
  const list = knownHouseholds().filter((h) => h.code !== code && h.name !== name);
  list.unshift({ code, name, at: Date.now() });
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 3))); } catch { /* egal */ }
}
export function forgetHousehold(code: string) {
  try { localStorage.setItem(KEY, JSON.stringify(knownHouseholds().filter((h) => h.code !== code))); } catch { /* egal */ }
}

export interface PreviewList { name: string; items: { name: string; qty: number; unit: Unit; note?: string }[] }
const IMPORTED = 'einkaufsapp-vorschau-uebernommen';

/** Offene Artikel aus dem Vorschau-Modus (Daten nur auf diesem Gerät), falls noch nicht übernommen. */
export function previewList(): PreviewList | null {
  try {
    if (localStorage.getItem(IMPORTED)) return null;
    const db = JSON.parse(localStorage.getItem('einkaufsapp-local-db') ?? 'null');
    const uid = localStorage.getItem('einkaufsapp-local-session');
    if (!db?.households) return null;
    const hid = (uid && db.userHousehold?.[uid]) || Object.keys(db.households)[0];
    if (!hid) return null;
    const items = Object.values((db.items?.[hid] ?? {}) as Record<string, { name: string; qty: number; unit: Unit; note?: string; done?: boolean }>)
      .filter((i) => i && !i.done && i.name)
      .map((i) => ({ name: i.name, qty: i.qty || 1, unit: i.unit || 'Stk', ...(i.note ? { note: i.note } : {}) }));
    return items.length ? { name: db.households[hid]?.name ?? 'Vorschau', items: items.slice(0, 200) } : null;
  } catch { return null; }
}
export function markPreviewImported() {
  try { localStorage.setItem(IMPORTED, '1'); } catch { /* egal */ }
}
