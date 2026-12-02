// Gelerntes anwenden: was der Haushalt bei einem Artikel zuletzt genau gewählt hat (Sorte, Produkt, Geschäft).
import type { Household } from './backend';
import { historyKey } from './backend';
import type { ParsedItem } from './parser';
import type { ItemPick, StoreOffer } from './savings';
import { normalize } from './savings';

export type NewItem = ParsedItem & { note?: string; pick?: ItemPick | null };

export function applyPrefs(items: ParsedItem[], household: Household, offers: StoreOffer[]): NewItem[] {
  return items.map((p) => {
    const pref = household.history?.[historyKey(p.name)]?.pref;
    if (!pref) return p;
    const out: NewItem = { ...p };
    if (pref.note) out.note = pref.note;
    if (pref.title) {
      const same = offers.filter((o) => normalize(o.title) === normalize(pref.title!));
      const o = same.find((x) => x.store === pref.store) ?? same.find((x) => x.chain === pref.chain);
      if (o) out.pick = { offerId: o.id, title: o.title, store: o.store, price: o.price };
    }
    return out;
  });
}
