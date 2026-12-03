// Mitdenken: Favoriten, die gerade (in euren Geschäften) im Angebot sind, oben in der Liste vorschlagen.
import { useEffect, useState } from 'preact/hooks';
import type { Backend, FavoriteDoc, Household, ItemDoc, User } from '../lib/backend';
import { favoriteStatus, generalTerm, type FavoriteOffer } from '../lib/products';
import { dayLabel } from '../lib/upcoming';
import type { StoreOffer } from '../lib/savings';
import { euro, matchesForItem, normalize } from '../lib/savings';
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

/** Aufklappbar oben auf dem Zettel: was von der Liste und den Favoriten in den nächsten Tagen ins Angebot kommt. */
export function SoonCard({ backend, household, items, offers, upcoming, favs: favsIn }: {
  backend: Backend; household: Household; items: ItemDoc[]; offers: StoreOffer[]; upcoming: StoreOffer[]; favs?: FavoriteDoc[];
}) {
  const [favs, setFavs] = useState<FavoriteDoc[]>(favsIn ?? []);
  const [open, setOpen] = useState(false);
  useEffect(() => (favsIn ? undefined : backend.watchFavorites(household.id, setFavs)), [backend, household.id, favsIn]);
  if (!upcoming.length) return null;
  const stores = household.selectedStores;
  const ok = (o: StoreOffer) => !stores.length || stores.includes(o.store);
  type Row = { key: string; name: string; o: StoreOffer; now: number | null; fav: boolean };
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const it of items.filter((i) => !i.done)) {
    const soon = matchesForItem(it, upcoming).filter(ok).sort((a, b) => a.price - b.price)[0];
    if (!soon) continue;
    const now = matchesForItem(it, offers).filter(ok).sort((a, b) => a.price - b.price)[0];
    seen.add(normalize(it.name));
    rows.push({ key: 'i' + it.id, name: it.name, o: soon, now: now?.price ?? null, fav: false });
  }
  for (const f of favs) {
    const term = generalTerm(f.name, f.brand);
    if (seen.has(normalize(term))) continue;
    const st = favoriteStatus(f, offers, upcoming);
    const soon = st.soonAll.find((x) => ok(x.offer) && (x.exact || f.onlyBrand === false || !f.brand));
    if (!soon) continue;
    rows.push({ key: 'f' + f.id, name: f.name, o: soon.offer, now: st.best?.offer.price ?? null, fav: true });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => (a.o.from ?? '').localeCompare(b.o.from ?? ''));
  return (
    <section class="soon-card" data-testid="soon-card">
      <button class="soon-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>⏳ <strong>Bald im Angebot:</strong> {rows.length} {rows.length === 1 ? 'Artikel' : 'Artikel'} von euch</span>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <ul class="soon-rows">
          {rows.map((r) => {
            const cheaper = r.now == null ? null : Math.round((r.now - r.o.price) * 100) / 100;
            return (
              <li key={r.key}>
                <span>{r.fav ? '⭐ ' : ''}<strong>{r.name}</strong>: ab {dayLabel(r.o.from ?? '')} bei {r.o.store} · {euro(r.o.price)}
                  <span class="small muted"> · {r.o.title}</span></span>
                {cheaper != null && (cheaper >= 0.1 ? <span class="small save"> · {euro(cheaper)} günstiger als jetzt</span> : <span class="small muted"> · nicht günstiger als jetzt</span>)}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
