// Mitdenken: Favoriten, die gerade (in euren Geschäften) im Angebot sind, oben in der Liste vorschlagen.
import { useEffect, useState } from 'preact/hooks';
import type { Backend, FavoriteDoc, Household, ItemDoc, User } from '../lib/backend';
import { generalTerm, offersForFavorite } from '../lib/products';
import type { StoreOffer } from '../lib/savings';
import { euro, normalize } from '../lib/savings';
import { IconClose, IconPlus } from './icons';

const KEY = 'einkaufsapp-fav-hinweis-weg';
const readGone = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

export function FavDeals({ backend, user, household, items, offers, toast }: {
  backend: Backend; user: User; household: Household; items: ItemDoc[]; offers: StoreOffer[]; toast: (m: string) => void;
}) {
  const [favs, setFavs] = useState<FavoriteDoc[]>([]);
  const [gone, setGone] = useState<string[]>(readGone);
  useEffect(() => backend.watchFavorites(household.id, setFavs), [backend, household.id]);
  const onList = new Set(items.filter((i) => !i.done).map((i) => normalize(i.name)));
  const stores = household.selectedStores;
  const deals = favs.map((f) => {
    const term = generalTerm(f.name, f.brand);
    if (onList.has(normalize(term))) return null;
    // Nur echte Treffer: genau diese Marke (oder bei „alle Marken“ das günstigste), in euren Geschäften
    const found = offersForFavorite(f, offers).filter((x) => (x.exact || f.onlyBrand === false) && (!stores.length || stores.includes(x.offer.store)));
    const best = found[0];
    if (!best) return null;
    const key = f.id + '|' + best.offer.id;
    return gone.includes(key) ? null : { f, term, o: best.offer, key };
  }).filter(Boolean).slice(0, 3) as { f: FavoriteDoc; term: string; o: StoreOffer; key: string }[];
  if (!deals.length) return null;
  const hide = (k: string) => { const n = [...gone, k].slice(-200); setGone(n); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* egal */ } };
  const add = (d: typeof deals[number]) => {
    backend.addItems(household.id, user.uid, [{ name: d.term, qty: 1, unit: 'Stk', note: d.f.onlyBrand === false ? undefined : d.f.brand?.split(',')[0], pick: { offerId: d.o.id, title: d.o.title, store: d.o.store, price: d.o.price } }]);
    toast(`${d.term} auf die Liste gesetzt`);
  };
  return (
    <section class="fav-deals" aria-label="Eure Favoriten im Angebot" data-testid="fav-deals">
      {deals.map((d) => (
        <div class="fav-deal" key={d.key}>
          <span class="fav-deal-text">⭐ <strong>{d.f.name}</strong> ist im Angebot: {d.o.store} · <strong>{euro(d.o.price)}</strong>{d.o.oldPrice ? <s class="muted"> {euro(d.o.oldPrice)}</s> : null}</span>
          <div class="row">
            <button class="btn small primary" onClick={() => add(d)} aria-label={`${d.f.name} auf die Liste`}><IconPlus size={14} /> Auf die Liste</button>
            <button class="iconbtn ghost small" onClick={() => hide(d.key)} aria-label="Hinweis ausblenden"><IconClose size={14} /></button>
          </div>
        </div>
      ))}
    </section>
  );
}
