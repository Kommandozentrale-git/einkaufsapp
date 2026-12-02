// Abhaken = gekauft: merkt sich den Kaufrhythmus (Nachkauf-Erinnerung) und die Ausgaben je Monat (Budget).
// Wird nur auf dem Gerät gezählt, das abhakt, damit nichts doppelt zählt.
import type { Backend, HistoryEntry, Household, ItemDoc } from './backend';
import { historyKey } from './backend';
import { isOn } from './features';
import { itemSaving, round2, type SavingsResult } from './savings';

const DAY = 86400000;
export const monthKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 7);

/** Geschätzter Preis und Ersparnis für einen Artikel, so wie Liste und Sparen ihn zeigen. */
export function priceOf(it: ItemDoc, household: Household, savings: SavingsResult | null): { cost: number; saved: number } | null {
  const a = savings?.analyses.find((x) => x.item.id === it.id);
  if (!a) return null;
  const shops = it.pick ? [it.pick.store] : household.selectedStores.length ? household.selectedStores : (savings?.plans[0]?.stores ?? []);
  const pool = (shops.length ? shops.filter((s) => a.bestByStore.has(s)) : [...a.bestByStore.keys()]).map((s) => a.bestByStore.get(s)!);
  const best = pool.sort((x, y) => x.cost - y.cost)[0];
  if (best) return { cost: best.cost, saved: itemSaving(a, best.offer, best.cost) };
  if (a.baselineSource === 'eigener Preis' && a.baseline !== null) return { cost: a.baseline, saved: 0 };
  return null;
}

/** Artikel abhaken oder zurückholen, dabei Kaufrhythmus und Monatsausgaben mitschreiben. */
export function setDone(backend: Backend, household: Household, it: ItemDoc, done: boolean, savings: SavingsResult | null) {
  backend.updateItem(household.id, it.id, { done });
  if (done === it.done) return;
  const set: Record<string, unknown> = {};
  const inc: Record<string, number> = {};
  if (isOn('budget')) {
    const p = priceOf(it, household, savings);
    const m = `spend.${monthKey()}`;
    const sign = done ? 1 : -1;
    if (p) { inc[`${m}.total`] = round2(sign * p.cost); if (p.saved) inc[`${m}.saved`] = round2(sign * p.saved); }
    inc[`${m}.n`] = sign;
  }
  if (done && isOn('nachkauf')) {
    const k = historyKey(it.name);
    const h: HistoryEntry | undefined = household.history?.[k];
    const now = Date.now();
    set[`history.${k}.name`] = it.name;
    if (!h) { set[`history.${k}.unit`] = it.unit; set[`history.${k}.qty`] = it.qty; set[`history.${k}.n`] = 1; set[`history.${k}.t`] = now; }
    // Mehrfaches Abhaken am selben Tag zählt als ein Kauf
    if (!h?.lb || now - h.lb > DAY / 2) {
      if (h?.lb) {
        const days = (now - h.lb) / DAY;
        // Ausreißer (Urlaub) dämpfen: gleitender Mittelwert
        set[`history.${k}.gap`] = round2(h.gap ? h.gap * 0.6 + days * 0.4 : days);
      }
      set[`history.${k}.lb`] = now;
      inc[`history.${k}.nb`] = 1;
    }
  }
  if (Object.keys(set).length || Object.keys(inc).length) backend.bump(household.id, set, inc);
}

export interface DueItem { key: string; name: string; gap: number; overdue: number; entry: HistoryEntry }

/** Was ist wohl bald wieder fällig? Nur mit mindestens zwei Käufen und erkennbarem Rhythmus. */
export function dueItems(household: Household, items: ItemDoc[], now = Date.now()): DueItem[] {
  const open = new Set(items.filter((i) => !i.done).map((i) => historyKey(i.name)));
  const out: DueItem[] = [];
  for (const [key, e] of Object.entries(household.history ?? {})) {
    if (!e.lb || !e.gap || (e.nb ?? 0) < 2 || open.has(key)) continue;
    if (e.gap < 1 || e.gap > 60) continue;
    const since = (now - e.lb) / DAY;
    // Einen Tag vorher erinnern; nach dem Dreifachen des Rhythmus nicht mehr (dann kauft ihr es wohl nicht mehr)
    if (since >= e.gap - 1 && since <= e.gap * 3) out.push({ key, name: e.name, gap: e.gap, overdue: since - e.gap, entry: e });
  }
  return out.sort((a, b) => b.overdue - a.overdue).slice(0, 8);
}
