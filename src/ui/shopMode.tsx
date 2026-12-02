// Einkaufsmodus: große Einträge zum Abhaken im Laden, nach Geschäft und Warengruppe, Erledigtes rutscht nach unten.
// Funktioniert ohne Empfang (Änderungen gehen später raus) und zeigt live, was die anderen schon in den Wagen gelegt haben.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Backend, Household, ItemDoc, User } from '../lib/backend';
import { setDone } from '../lib/bought';
import { CardsButton, useInStore } from './extras';
import { categorize, emojiFor } from '../lib/categories';
import { formatQty } from '../lib/parser';
import type { SavingsResult } from '../lib/savings';
import { evaluatePlan } from '../lib/savings';
import { mergeOrder, orderOf, shopKey } from '../lib/shopOrder';
import { useFeature } from './bausteine';
import { IconCheck, IconClose } from './icons';

export function ShopMode({ backend, household, user, items, savings, onClose, vibrate }: {
  backend: Backend; household: Household; user?: User; items: ItemDoc[]; savings: SavingsResult | null; onClose: () => void; vibrate: (ms?: number) => void;
}) {
  const learn = useFeature('ladenreihenfolge');
  const stores = household.selectedStores;
  const [store, setStore] = useState<string | null>(stores.length === 1 ? stores[0] : null);
  const seen = useRef<Record<string, string[]>>({});
  useInStore(backend, household, user, store);
  const startedDone = useRef(new Set(items.filter((i) => i.done).map((i) => i.id)));

  // Bildschirm im Laden nicht ausgehen lassen (wenn das Handy es kann)
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<typeof lock> } }).wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined);
    return () => { lock?.release().catch(() => undefined); };
  }, []);

  const plan = savings && stores.length ? evaluatePlan(stores, savings.analyses) : null;
  const inStore = (it: ItemDoc) => {
    if (!store) return true;
    if (it.pick) return it.pick.store === store;
    const s = plan?.assignment.get(it.id);
    return s === store || s == null; // "egal wo" überall zeigen
  };
  const key = shopKey(store);
  const learned = learn ? household.shopOrder?.[key] : undefined;
  const open = items.filter((i) => !i.done && inStore(i))
    .sort((a, b) => orderOf(learned, categorize(a.name).id) - orderOf(learned, categorize(b.name).id) || a.name.localeCompare(b.name, 'de'));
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

  const tick = (it: ItemDoc) => {
    vibrate(15);
    if (!it.done) {
      const c = categorize(it.name).id;
      const list = (seen.current[key] ??= []);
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
      <ul class="shop-list">
        {open.map((it) => (
          <li key={it.id}>
            <button class="shop-item" onClick={() => tick(it)} aria-label={`${it.name} in den Wagen`} data-testid="shop-item">
              <span class="shop-check" aria-hidden="true" />
              <span class="shop-emoji" aria-hidden="true">{emojiFor(it.name)}</span>
              <span class="shop-main">
                <strong>{it.name}</strong>
                {(it.note || it.pick) && <span class="small muted">{it.pick ? it.pick.title : it.note}</span>}
              </span>
              {(it.qty !== 1 || it.unit !== 'Stk') && <span class="shop-qty">{formatQty(it.qty, it.unit)}</span>}
            </button>
          </li>
        ))}
      </ul>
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
