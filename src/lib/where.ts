// Wo gibt es einen Artikel? Nur aus Quellen, die die App wirklich hat – und immer mit Herkunft.
// Ein vollständiges Sortiment je Filiale gibt es nicht kostenlos; was die App nicht weiß, sagt sie auch so.
import { historyKey, type FavoriteDoc, type Household, type ItemDoc } from './backend';
import { generalTerm } from './products';
import { euro, normalize } from './savings';

export type WhereSource = 'auswahl' | 'bon' | 'datenbank';
export interface WhereHint { source: WhereSource; text: string; store?: string }

/** Passender Favorit zu einem Listenartikel: zuerst über die eingetragene Sorte, sonst über den Oberbegriff. */
export function favoriteFor(it: Pick<ItemDoc, 'name' | 'note'>, favs: FavoriteDoc[]): FavoriteDoc | undefined {
  const note = it.note ? normalize(it.note) : '';
  return (note ? favs.find((f) => normalize(f.name) === note) : undefined)
    ?? favs.find((f) => normalize(generalTerm(f.name, f.brand)) === normalize(it.name));
}

export function whereHint(it: Pick<ItemDoc, 'name' | 'note'>, household: Pick<Household, 'history' | 'bonWhere'>, favs: FavoriteDoc[]): WhereHint | null {
  const pref = household.history?.[historyKey(it.name)]?.pref;
  if (pref?.store) return { source: 'auswahl', store: pref.store, text: `Eure Wahl: sonst bei ${pref.store}` };
  const bw = household.bonWhere?.[historyKey(it.name)];
  if (bw) return { source: 'bon', store: bw.store, text: `Euer Kassenbon: zuletzt bei ${bw.store} für ${euro(bw.price)}` };
  const f = favoriteFor(it, favs);
  if (f?.paid?.store) return { source: 'bon', store: f.paid.store, text: `Euer Kassenbon: zuletzt bei ${f.paid.store} für ${euro(f.paid.price)}` };
  if (f?.stores?.length) return { source: 'datenbank', text: `Produktdatenbank: z. B. bei ${f.stores.slice(0, 3).join(', ')} (deutschlandweit, ohne Gewähr)` };
  return null;
}
