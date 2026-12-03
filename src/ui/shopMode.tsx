// Einkaufsmodus: große Einträge zum Abhaken im Laden, nach Geschäft und Warengruppe, Erledigtes rutscht nach unten.
// Funktioniert ohne Empfang (Änderungen gehen später raus) und zeigt live, was die anderen schon in den Wagen gelegt haben.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Backend, FavoriteDoc, Household, ItemDoc, User } from '../lib/backend';
import { setDone } from '../lib/bought';
import { CardsButton, useInStore } from './extras';
import { categorize, emojiFor } from '../lib/categories';
import { formatQty } from '../lib/parser';
import type { SavingsResult } from '../lib/savings';
import { euro, evaluatePlan, normalize } from '../lib/savings';
import { whereHint } from '../lib/where';
import { mapsUrl } from './tourTab';
import { mergeOrder, orderOf, shopKey } from '../lib/shopOrder';
import { useFeature } from './bausteine';
import { IconCheck, IconClose, IconNav } from './icons';

export function ShopMode({ backend, household, user, items, savings, onClose, vibrate }: {
  backend: Backend; household: Household; user?: User; items: ItemDoc[]; savings: SavingsResult | null; onClose: () => void; vibrate: (ms?: number) => void;
}) {
  const learn = useFeature('ladenreihenfolge');
  const wohin = useFeature('wohin');
  const [favs, setFavs] = useState<FavoriteDoc[]>([]);
  useEffect(() => (wohin ? backend.watchFavorites(household.id, setFavs) : undefined), [backend, household.id, wohin]);
  // Ohne selbst gewählte Geschäfte: der günstigste Vorschlag aus „Sparen“ (nur mit Baustein „Wo gibt es was?“)
  const chosen = household.selectedStores;
  const suggested = wohin && !chosen.length && !!savings?.plans[0]?.stores.length;
  const base = chosen.length ? chosen : suggested ? savings!.plans[0].stores : [];
  const plan = savings && base.length ? evaluatePlan(base, savings.analyses) : null;
  // Ohne Angebot: kennt die App das Geschäft aus eurem Bon oder eurer Wahl und ist es auf der Tour, kommt der Artikel dorthin
  const known = (it: ItemDoc): string | null => {
    const h = wohin ? whereHint(it, household, favs) : null;
    if (!h?.store) return null;
    const n = normalize(h.store);
    return base.find((s) => normalize(s) === n || normalize(s).startsWith(n + ' ')) ?? null;
  };
  const storeOf = (it: ItemDoc): string | null => it.pick?.store ?? plan?.assignment.get(it.id) ?? known(it);
  const openAll = items.filter((i) => !i.done);
  const extra = wohin ? [...new Set(openAll.map((i) => i.pick?.store).filter((s): s is string => !!s && !base.includes(s)))] : [];
  const stores = wohin ? [...base, ...extra].filter((s) => chosen.length === 1 || openAll.some((i) => storeOf(i) === s)) : chosen;
  const [store, setStore] = useState<string | null>(chosen.length === 1 ? chosen[0] : null);
  const seen = useRef<Record<string, string[]>>({});
  useInStore(backend, household, user, store);
  const startedDone = useRef(new Set(items.filter((i) => i.done).map((i) => i.id)));

  // Bildschirm im Laden nicht ausgehen lassen (wenn das Handy es kann)
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<typeof lock> } }).wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined);
    return () => { lock?.release().catch(() => undefined); };
  }, []);

  const inStore = (it: ItemDoc) => {
    if (!store) return true;
    const s = storeOf(it);
    return s === store || s == null; // "egal wo" überall zeigen
  };
  const sortFor = (st: string | null) => {
    const learned = learn ? household.shopOrder?.[shopKey(st)] : undefined;
    return (a: ItemDoc, b: ItemDoc) => orderOf(learned, categorize(a.name).id) - orderOf(learned, categorize(b.name).id) || a.name.localeCompare(b.name, 'de');
  };
  const open = items.filter((i) => !i.done && inStore(i)).sort(sortFor(store));
  // Aufgeteilt nach Geschäften, wenn „Alles“ gewählt ist und die App weiß, wohin
  const grouped = wohin && !store && stores.length > 0;
  const groups = grouped ? stores.map((s) => ({ store: s, list: open.filter((i) => storeOf(i) === s) })).filter((g) => g.list.length) : [];
  const anywhere = grouped ? open.filter((i) => !storeOf(i) || !stores.includes(storeOf(i)!)) : [];
  const why = (it: ItemDoc, st: string | null): string | null => {
    if (!wohin) return null;
    if (it.pick && (!st || it.pick.store === st)) return `${it.pick.title} · ${euro(it.pick.price)}${st ? '' : ` bei ${it.pick.store}`}`;
    const b = st ? savings?.analyses.find((a) => a.item.id === it.id)?.bestByStore.get(st) : undefined;
    if (b) return `Prospekt: ${b.offer.title} · ${euro(b.cost)}${b.offer.coupon ? ` · ${b.offer.couponHint ?? 'mit App/Coupon'}` : ''}`;
    return whereHint(it, household, favs)?.text ?? null;
  };
  // Im Wagen: was in diesem Einkauf abgehakt wurde (auch von den anderen), zuletzt abgehakt oben
  const inCart = items.filter((i) => i.done && !startedDone.current.has(i.id));
  const total = open.length + inCart.length;

  const save = () => {
    if (!learn) return;
    const patch = { ...(household.shopOrder ?? {}) };
    let changed = false;
    for (const [k, list] of Object.entries(seen.current)) {
      const merged = mergeOrder(patch[k] ?? [], list);
      if (merged.join() !== (patch[k] ?? []).join()) { patch[k] = merged; changed = true; }
    }
    if (changed) backend.updateHousehold(household.id, { shopOrder: patch });
  };
  const close = () => { save(); onClose(); };

  const tick = (it: ItemDoc, at: string | null = store) => {
    vibrate(15);
    if (!it.done) {
      const c = categorize(it.name).id;
      const list = (seen.current[shopKey(at)] ??= []);
      if (!list.includes(c)) list.push(c);
    }
    setDone(backend, household, it, !it.done, savings);
  };

  return (
    <div class="shop" role="dialog" aria-modal="true" aria-label="Einkaufen">
      <header class="shop-head">
        <div class="row between">
          <h2>🛒 Einkaufen</h2>
          <CardsButton />
          <button class="btn small" onClick={close} aria-label="Einkauf beenden"><IconClose size={16} /> Fertig</button>
        </div>
        <div class="shop-progress" aria-label={`${inCart.length} von ${total} im Wagen`}>
          <div class="bar"><span style={{ width: `${total ? (inCart.length / total) * 100 : 100}%` }} /></div>
          <span class="small"><strong>{inCart.length}</strong> von {total} im Wagen</span>
        </div>
        {stores.length > 1 && (
          <div class="chips scroll" role="group" aria-label="Geschäft">
            <button class={`chip ${store === null ? 'on' : ''}`} onClick={() => setStore(null)}>Alles</button>
            {stores.map((s) => <button key={s} class={`chip ${store === s ? 'on' : ''}`} onClick={() => setStore(s)}>{s}</button>)}
          </div>
        )}
      </header>
      {suggested && open.length > 0 && <p class="small muted shop-note" data-testid="shop-suggest">Vorschlag der App: die günstigste Kombination laut Prospekt. Eigene Geschäfte könnt ihr unter „Sparen“ wählen.</p>}
      {store && wohin && <a class="btn small shop-route" href={mapsUrl(store)} target="_blank" rel="noopener"><IconNav size={16} /> Weg zu {store}</a>}
      {grouped ? (
        <>
          {groups.map((g, n) => (
            <section class="shop-stop" key={g.store} data-testid="shop-stop">
              <div class="shop-stop-head">
                <h3><span class="stop-no">{n + 1}</span> {g.store}</h3>
                <a class="btn small" href={mapsUrl(g.store)} target="_blank" rel="noopener" aria-label={`Weg zu ${g.store}`}><IconNav size={16} /> Weg</a>
              </div>
              <ul class="shop-list">{g.list.sort(sortFor(g.store)).map((it) => <Row key={it.id} it={it} why={why(it, g.store)} onTick={() => tick(it, g.store)} />)}</ul>
            </section>
          ))}
          {anywhere.length > 0 && (
            <section class="shop-stop" data-testid="shop-anywhere">
              <div class="shop-stop-head"><h3>{groups.length ? 'Egal wo' : 'Eure Liste'}</h3></div>
              <p class="small muted">Gerade kein Angebot in diesen Geschäften. Gibt es in den meisten Läden, kauft es dort, wo ihr gerade seid.</p>
              <ul class="shop-list">{anywhere.map((it) => <Row key={it.id} it={it} why={why(it, null)} onTick={() => tick(it, null)} />)}</ul>
            </section>
          )}
        </>
      ) : (
        <ul class="shop-list">
          {open.map((it) => <Row key={it.id} it={it} why={why(it, store)} onTick={() => tick(it)} />)}
        </ul>
      )}
      {open.length === 0 && (
        <div class="empty"><p class="big-emoji" aria-hidden="true">🎉</p><p><strong>{store ? `Bei ${store} alles erledigt.` : 'Alles im Wagen!'}</strong></p></div>
      )}
      {inCart.length > 0 && (
        <section class="shop-cart" aria-label="Im Wagen">
          <h3 class="small muted">Im Wagen</h3>
          <ul class="shop-list">
            {inCart.map((it) => (
              <li key={it.id}>
                <button class="shop-item done" onClick={() => tick(it)} aria-label={`${it.name} zurück auf die Liste`}>
                  <span class="shop-check on" aria-hidden="true"><IconCheck size={16} /></span>
                  <span class="shop-main"><strong>{it.name}</strong></span>
                  {(it.qty !== 1 || it.unit !== 'Stk') && <span class="shop-qty">{formatQty(it.qty, it.unit)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {open.length === 0 && <button class="btn primary big" onClick={close}>Einkauf beenden</button>}
    </div>
  );
}

function Row({ it, why, onTick }: { it: ItemDoc; why: string | null; onTick: () => void }) {
  const sub = why ?? (it.pick ? it.pick.title : it.note);
  return (
    <li>
      <button class="shop-item" onClick={onTick} aria-label={`${it.name} in den Wagen`} data-testid="shop-item" data-cat={categorize(it.name).id}>
        <span class="shop-check" aria-hidden="true" />
        <span class="shop-emoji" aria-hidden="true">{emojiFor(it.name)}</span>
        <span class="shop-main">
          <strong>{it.name}</strong>
          {why && it.note && !it.pick && <span class="small muted">{it.note}</span>}
          {sub && <span class={`small ${why ? 'shop-why' : 'muted'}`} data-testid={why ? 'shop-why' : undefined}>{sub}</span>}
        </span>
        {(it.qty !== 1 || it.unit !== 'Stk') && <span class="shop-qty">{formatQty(it.qty, it.unit)}</span>}
      </button>
    </li>
  );
}
