// Liste sortiert sich nach dem Laden: Reihenfolge, in der ihr die Warengruppen abhakt, je Geschäft merken.
import { categoryOrder } from './categories';
import { historyKey } from './backend';

export const shopKey = (store: string | null) => (store ? historyKey(store) : 'alle');

/** Neue Reihenfolge: in diesem Einkauf abgehakte Gruppen zuerst in ihrer Reihenfolge, nicht besuchte behalten ihren Platz relativ dazu. */
export function mergeOrder(old: string[], seen: string[]): string[] {
  if (seen.length < 2) return old;
  const out: string[] = [];
  const rest = old.filter((c) => !seen.includes(c));
  // Nicht besuchte Gruppen dort einfügen, wo sie vorher zwischen den besuchten standen
  let ri = 0;
  for (const c of seen) {
    const before = old.indexOf(c);
    while (ri < rest.length && before >= 0 && old.indexOf(rest[ri]) < before) out.push(rest[ri++]);
    out.push(c);
  }
  while (ri < rest.length) out.push(rest[ri++]);
  return out;
}

/** Sortierschlüssel einer Warengruppe: gelernte Reihenfolge, sonst übliche Reihenfolge. */
export function orderOf(learned: string[] | undefined, cat: string): number {
  const i = learned?.indexOf(cat) ?? -1;
  return i >= 0 ? i : 100 + categoryOrder(cat);
}
