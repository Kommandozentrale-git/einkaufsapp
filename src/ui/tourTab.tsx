import type { Backend, Household, ItemDoc } from '../lib/backend';
import { formatQty } from '../lib/parser';
import type { SavingsResult } from '../lib/savings';
import { euro, evaluatePlan } from '../lib/savings';
import { IconCheck, IconNav } from './icons';
import { setDone } from '../lib/bought';
import { DetourNote } from './extras';

interface Props {
  backend: Backend;
  household: Household;
  items: ItemDoc[];
  savings: SavingsResult | null;
  goSave: () => void;
  toast?: (m: string, undo?: () => void) => void;
}

export function mapsUrl(store: string): string {
  const q = encodeURIComponent(store);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios ? `https://maps.apple.com/?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`;
}

export function TourTab({ backend, household, items, savings, goSave, toast }: Props) {
  const stores = household.selectedStores;
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  const clearDone = () => {
    const removed = [...done];
    backend.deleteItems(household.id, removed.map((d) => d.id));
    toast?.(`${removed.length} erledigte gelöscht`, () => backend.restoreItems(household.id, removed));
  };

  if (!stores.length) {
    return (
      <div class="tab">
        <header class="topbar"><h1>Einkaufstour</h1></header>
        <div class="empty">
          <p class="muted">Wählt zuerst, in welchen Geschäften ihr einkaufen wollt. Die App schlägt euch die günstigste Kombination vor.</p>
          <button class="btn primary big" onClick={goSave}>Zum Sparvorschlag</button>
        </div>
      </div>
    );
  }

  const plan = savings ? evaluatePlan(stores, savings.analyses) : null;
  const groups = new Map<string, ItemDoc[]>(stores.map((s) => [s, []]));
  const anywhere: ItemDoc[] = [];
  for (const it of open) {
    const s = plan?.assignment.get(it.id);
    if (s && groups.has(s)) groups.get(s)!.push(it); else anywhere.push(it);
  }

  const costFor = (it: ItemDoc, store: string) => savings?.analyses.find((a) => a.item.id === it.id)?.bestByStore.get(store);

  return (
    <div class="tab">
      <header class="topbar">
        <h1>Einkaufstour</h1>
        {plan && <span class="muted small">ca. {euro(plan.total)}{plan.savings > 0 && <> · <span class="save">{euro(plan.savings)} gespart</span></>}</span>}
      </header>
      {open.length > 0 && <DetourNote household={household} savings={savings} />}
      {open.length === 0 && <div class="empty"><p>Alles erledigt. 🎉</p></div>}
      {open.length > 0 && [...groups.entries()].filter(([, list]) => list.length > 0 || stores.length === 1).map(([store, list]) => (
        <section class="stop" key={store} data-testid="stop">
          <div class="row between">
            <h2>{store}</h2>
            <a class="btn small" href={mapsUrl(store)} target="_blank" rel="noopener"><IconNav size={16} /> Route</a>
          </div>
          {list.length === 0 ? <p class="muted small">Hier gibt es gerade nichts Günstigeres für euch.</p> : (
            <ul class="items compact">
              {list.map((it) => {
                const c = costFor(it, store);
                return (
                  <li class="item" key={it.id}>
                    <button class="check" aria-label={`${it.name} abhaken`} onClick={() => setDone(backend, household, it, true, savings)} />
                    <div class="item-main">
                      <span class="item-name static">{it.name} <span class="muted small">{formatQty(it.qty, it.unit)}</span></span>
                      {c && <span class={`badge ${c.offer.coupon ? 'coupon' : ''}`}>{c.offer.title} · {euro(c.cost)}{c.offer.coupon ? ` · ${c.offer.couponHint ?? 'mit App/Coupon'}` : ''}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
      {anywhere.length > 0 && (
        <section class="stop" data-testid="stop-anywhere">
          <h2>Egal wo</h2>
          <p class="muted small">Kein Angebot in euren Geschäften, kauft es dort, wo ihr gerade seid.</p>
          <ul class="items compact">
            {anywhere.map((it) => (
              <li class="item" key={it.id}>
                <button class="check" aria-label={`${it.name} abhaken`} onClick={() => setDone(backend, household, it, true, savings)} />
                <span class="item-name static">{it.name} <span class="muted small">{formatQty(it.qty, it.unit)}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {done.length > 0 && (
        <details class="done-section tour-done" open={open.length === 0}>
          <summary class="small"><IconCheck size={14} /> {done.length} erledigt</summary>
          <ul class="items compact">
            {done.map((it) => (
              <li class="item is-done" key={it.id}>
                <button class="check on" aria-label={`${it.name} wieder offen`} onClick={() => setDone(backend, household, it, false, savings)}><IconCheck size={14} /></button>
                <span class="item-name static">{it.name}</span>
              </li>
            ))}
          </ul>
          <button class="btn small" onClick={clearDone}>Erledigte von der Liste löschen</button>
        </details>
      )}
      <button class="link" onClick={goSave}>Andere Geschäfte wählen</button>
    </div>
  );
}
