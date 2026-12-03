// "Lieber warten?": Angebote, die in den nächsten Tagen beginnen und günstiger sind als heute.
import type { Item, StoreOffer } from './savings';
import { costForOffer, euro, matchesForItem, round2 } from './savings';

export interface SoonDeal { offer: StoreOffer; cost: number; save: number | null; from: string }

const DAYS = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];
export function dayLabel(from: string, today = new Date()): string {
  const d = new Date(from.slice(0, 10) + 'T12:00:00');
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  const diff = Math.round((d.getTime() - t.getTime()) / 86400000);
  // Überall gleich: Wochentag und Datum, „morgen“ nur als Zusatz
  const date = DAYS[d.getDay()] + ' ' + d.getDate() + '.' + (d.getMonth() + 1) + '.';
  return diff === 1 ? `morgen, ${date}` : date;
}

/** Günstigstes kommendes Angebot, wenn es spürbar günstiger ist als heute (mind. 10 Cent und 5 %), oder es heute gar keins gibt. */
export function soonDeal(item: Pick<Item, 'name' | 'qty' | 'unit' | 'note'>, upcoming: StoreOffer[], nowCost: number | null, stores: string[] = []): SoonDeal | null {
  let best: SoonDeal | null = null;
  for (const o of matchesForItem(item, upcoming)) {
    if (stores.length && !stores.includes(o.store)) continue;
    const cost = costForOffer(item, o);
    if (!best || cost < best.cost) best = { offer: o, cost, save: null, from: o.from ?? '' };
  }
  if (!best) return null;
  if (nowCost != null) {
    const save = round2(nowCost - best.cost);
    if (save < 0.1 || save < nowCost * 0.05) return null;
    best.save = save;
  }
  return best;
}

export function soonText(d: SoonDeal): string {
  return `ab ${dayLabel(d.from)} bei ${d.offer.store} ${euro(d.cost)}${d.save ? ` (${euro(d.save)} günstiger)` : ''}`;
}
