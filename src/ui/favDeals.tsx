// Mitdenken: Favoriten, die gerade (in euren Geschäften) im Angebot sind, oben in der Liste vorschlagen.
import { useEffect, useState } from 'preact/hooks';
import type { Backend, FavoriteDoc, Household, ItemDoc, User } from '../lib/backend';
import { favoriteStatus, generalTerm, type FavoriteOffer } from '../lib/products';
import { dayLabel } from '../lib/upcoming';
import type { StoreOffer } from '../lib/savings';
import { euro, normalize } from '../lib/savings';
import { IconClose, IconPlus } from './icons';

const KEY = 'einkaufsapp-fav-hinweis-weg';
const readGone = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

export function FavDeals({ backend, user, household, items, offers, upcoming = [], preferStores = [], toast }: {
  backend: Backend; user: User; household: Household; items: ItemDoc[]; offers: StoreOffer[]; upcoming?: StoreOffer[]; preferStores?: string[]; toast: (m: string) => void;
}) {
  const [favs, setFavs] = useState<FavoriteDoc[]>([]);
  const [gone, setGone] = useState<string[]>(readGone);
  const [all, setAll] = useState(false);
  useEffect(() => backend.watchFavorites(household.id, setFavs), [backend, household.id]);
  const onList = new Set(items.filter((i) => !i.done).map((i) => normalize(i.name)));
  const stores = household.selectedStores;
  const inStores = (x: FavoriteOffer) => !stores.length || stores.includes(x.offer.store);
  // Nur echte Treffer: genau diese Marke (oder bei „alle Marken“ bzw. Bon-Favoriten ohne Marke das günstigste), in euren Geschäften
  const real = (f: FavoriteDoc) => (x: FavoriteOffer) => (x.exact || f.onlyBrand === false || !f.brand) && inStores(x);
  type Deal = { f: FavoriteDoc; term: string; o: StoreOffer; key: string; soon: boolean; belowPaid: number | null; stockUp: boolean };
  const deals: Deal[] = [];
  for (const f of favs) {
    const term = generalTerm(f.name, f.brand);
    if (onList.has(normalize(term))) continue;
    const st = favoriteStatus(f, offers, upcoming, preferStores);
    const now = st.found.find(real(f));
    const soon = st.soon.find(real(f));
    const pick = now ?? soon;
    if (!pick) continue;
    const key = f.id + '|' + pick.offer.id;
    if (gone.includes(key)) continue;
    deals.push({ f, term, o: pick.offer, key, soon: !now, belowPaid: now ? st.belowPaid : null, stockUp: !!now && st.stockUp });
  }
  // Jetzt vor bald, dann was am meisten unter eurem Preis liegt
  deals.sort((a, b) => Number(a.soon) - Number(b.soon) || (b.belowPaid ?? 0) - (a.belowPaid ?? 0));
  if (!deals.length) return null;
  const shown = all ? deals : deals.slice(0, 3);
  const hide = (k: string) => { const n = [...gone, k].slice(-200); setGone(n); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* egal */ } };
  const add = (d: Deal) => {
    backend.addItems(household.id, user.uid, [{ name: d.term, qty: d.stockUp ? 2 : 1, unit: 'Stk', note: d.f.onlyBrand === false ? undefined : (d.f.brand?.split(',')[0] || (d.f.name !== d.term ? d.f.name : undefined)), pick: d.soon ? null : { offerId: d.o.id, title: d.o.title, store: d.o.store, price: d.o.price } }]);
    toast(`${d.term} auf die Liste gesetzt`);
  };
  return (
    <section class="fav-deals" aria-label="Eure Favoriten im Angebot" data-testid="fav-deals">
      {shown.map((d) => (
        <div class={`fav-deal ${d.soon ? 'soon' : ''}`} key={d.key} data-testid={d.soon ? 'fav-deal-soon' : 'fav-deal'}>
          <span class="fav-deal-text">
            {d.soon
              ? <>⏳ <strong>{d.f.name}</strong> kommt ins Angebot: ab {dayLabel(d.o.from ?? '')} bei {d.o.store} · <strong>{euro(d.o.price)}</strong></>
              : <>⭐ <strong>{d.f.name}</strong> ist im Angebot: {d.o.store} · <strong>{euro(d.o.price)}</strong>{d.o.oldPrice ? <s class="muted"> {euro(d.o.oldPrice)}</s> : null}</>}
            {d.belowPaid ? <span class="small"> · {d.belowPaid} % unter eurem Bon-Preis</span> : null}
            {d.stockUp ? <span class="small"> · hält lange, Vorrat lohnt sich</span> : null}
          </span>
          <div class="row">
            <button class="btn small primary" onClick={() => add(d)} aria-label={`${d.f.name} auf die Liste`}><IconPlus size={14} /> {d.stockUp ? '2 auf die Liste' : 'Auf die Liste'}</button>
            <button class="iconbtn ghost small" onClick={() => hide(d.key)} aria-label="Hinweis ausblenden"><IconClose size={14} /></button>
          </div>
        </div>
      ))}
      {deals.length > 3 && <button class="link small left" onClick={() => setAll(!all)}>{all ? 'Weniger zeigen' : `${deals.length - 3} weitere Favoriten mit Angebot`}</button>}
    </section>
  );
}
