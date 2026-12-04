import { useState } from 'preact/hooks';
import type { Backend, Household } from '../lib/backend';
import type { OffersState } from '../lib/offers';
import { formatQty } from '../lib/parser';
import type { Plan, SavingsResult } from '../lib/savings';
import { euro, evaluatePlan, priceKey } from '../lib/savings';
import { BudgetCard } from './extras';
import { useFeature } from './bausteine';

interface Props {
  backend: Backend;
  household: Household;
  savings: SavingsResult | null;
  offers: OffersState | null;
  allStores: string[];
  goTour: () => void;
  toast: (m: string, undo?: () => void) => void;
  uid?: string;
}

export function SaveTab({ backend, household, savings, offers, allStores, goTour, toast }: Props) {
  const fMonth = useFeature('bonmonat');
  const fBon = useFeature('bon');
  const spendTab = fMonth && fBon;
  const choose = async (stores: string[]) => {
    await backend.updateHousehold(household.id, { selectedStores: stores });
    toast('Geschäfte gewählt');
    goTour();
  };
  const toggleStore = (s: string) => {
    const set = new Set(household.selectedStores);
    if (set.has(s)) set.delete(s); else set.add(s);
    backend.updateHousehold(household.id, { selectedStores: [...set] });
  };

  const best = savings?.plans[0];
  const alternatives = savings?.plans.slice(1, 5) ?? [];
  const current = savings && household.selectedStores.length ? evaluatePlan(household.selectedStores, savings.analyses) : null;
  const openCount = savings?.analyses.length ?? 0;

  return (
    <div class="tab">
      <header class="topbar"><h1>Sparen</h1>{offers?.updatedAt && <span class="muted small">Angebote vom {new Date(offers.updatedAt).toLocaleDateString('de-DE')}</span>}</header>

      {offers && offers.missing.length > 0 && (
        <div class="notice">Angebote für {offers.missing.map((p) => p.name).join(', ')} werden vorbereitet. Das dauert beim ersten Mal bis zu einer Stunde.</div>
      )}

      {openCount === 0 ? (
        <div class="empty"><p class="muted">Sobald etwas auf der Liste steht, rechne ich hier aus, wo ihr am günstigsten einkauft.</p></div>
      ) : !offers ? (
        <div class="empty"><p class="muted">Angebote werden geladen …</p></div>
      ) : (
        <>
          {best ? (
            <section class="hero" data-testid="best-plan">
              <p class="eyebrow">Bester Vorschlag</p>
              <h2>{best.stores.join(' + ')}</h2>
              <div class="hero-nums">
                <div><span class="num">{euro(best.total)}</span><span class="lbl">ca. Einkauf{(() => { const n = [...best.assignment.values()].filter(Boolean).length; return n < openCount ? ` für ${n} von ${openCount} Artikeln` : ''; })()}</span></div>
                {best.savings > 0 && <div><span class="num save">{euro(best.savings)}</span><span class="lbl">gespart</span></div>}
              </div>
              <button class="btn light big" onClick={() => choose(best.stores)}>Diese Geschäfte wählen</button>
            </section>
          ) : (
            <div class="notice">Für eure Artikel gibt es gerade keine passenden Angebote an euren Orten.</div>
          )}

          {alternatives.length > 0 && (
            <section>
              <h2 class="small-h">Weitere Möglichkeiten</h2>
              <ul class="cards">
                {alternatives.map((p) => <PlanRow key={p.stores.join()} plan={p} onChoose={() => choose(p.stores)} />)}
              </ul>
            </section>
          )}

          {savings && savings.topItems.length > 0 && (
            <section>
              <h2 class="small-h">Hier spart ihr am meisten</h2>
              <ul class="cards">
                {savings.topItems.slice(0, 6).map((t) => (
                  <li class="card row between" key={t.item.id}>
                    <div>
                      <strong>{t.item.name}</strong> <span class="muted small">{formatQty(t.item.qty, t.item.unit)}</span>
                      <div class="muted small">{t.offer.title} · {t.store}{t.offer.coupon ? ` · ${t.offer.couponHint ?? 'mit App/Coupon'}` : ''}</div>
                    </div>
                    <div class="right"><div class="save">−{euro(t.saving)}</div><div class="muted small">{euro(t.cost)}</div></div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {savings && savings.unpriced.length > 0 && (
            <section>
              <h2 class="small-h">Ohne Preis ({savings.unpriced.length})</h2>
              <p class="muted small">Für diese Artikel gibt es kein Angebot. Tragt einmal den üblichen Preis ein, dann rechnet die App ihn mit.</p>
              <ul class="cards">
                {savings.unpriced.map((it) => { const pu = it.unit === 'g' ? 'kg' : it.unit === 'ml' ? 'l' : it.unit; return <PriceRow key={it.id} name={it.name} unit={pu} onSave={(price) => {
                  backend.setPrice(household.id, priceKey(it.name), { name: it.name, price, unit: pu });
                  toast(`Preis für ${it.name} gespeichert`);
                }} />; })}
              </ul>
            </section>
          )}

          <section>
            <h2 class="small-h">Geschäfte selbst wählen</h2>
            <div class="segmented small" role="group" aria-label="Höchstens so viele Geschäfte">
              {[1, 2, 3].map((n) => (
                <button key={n} class={household.maxStores === n ? 'on' : ''} aria-pressed={household.maxStores === n} onClick={() => backend.updateHousehold(household.id, { maxStores: n })}>
                  max. {n} {n === 1 ? 'Geschäft' : 'Geschäfte'}
                </button>
              ))}
            </div>
            {allStores.length === 0 ? <p class="muted small">Noch keine Geschäfte mit Angeboten gefunden.</p> : (
              <ul class="chips">
                {allStores.map((s) => (
                  <li key={s}><button class={`chip ${household.selectedStores.includes(s) ? 'on' : ''}`} aria-pressed={household.selectedStores.includes(s)} onClick={() => toggleStore(s)}>{s}</button></li>
                ))}
              </ul>
            )}
            {current && (
              <div class="card row between" data-testid="current-plan">
                <div><strong>Eure Auswahl</strong><div class="muted small">{household.selectedStores.join(' + ')}</div></div>
                <div class="right"><div>{euro(current.total)}</div>{current.savings > 0 && <div class="save small">{euro(current.savings)} gespart</div>}</div>
              </div>
            )}
            {household.selectedStores.length > 0 && <button class="btn primary big" onClick={goTour}>Zur Einkaufstour</button>}
          </section>

          <p class="muted tiny">Alle Beträge sind Schätzungen aus Prospekt-Angeboten und euren eingetragenen Preisen. Persönliche Coupons aus Payback, Lidl Plus oder der Rewe-App kann die App nicht sehen; Angebote, die nur mit App oder Karte gelten, sind markiert.</p>
        </>
      )}
      {/* Mit Reiter „Ausgaben“ stehen Bons und Monatsübersicht dort */}
      {!spendTab && <BudgetCard backend={backend} household={household} />}
    </div>
  );
}

function PlanRow({ plan, onChoose }: { plan: Plan; onChoose: () => void }) {
  return (
    <li class="card row between">
      <div><strong>{plan.stores.join(' + ')}</strong><div class="muted small">ca. {euro(plan.total)} für {[...plan.assignment.values()].filter(Boolean).length} Artikel{plan.savings > 0 ? ' · ' : ''}{plan.savings > 0 && <span class="save">{euro(plan.savings)} gespart</span>}</div></div>
      <button class="btn small" onClick={onChoose}>Wählen</button>
    </li>
  );
}

function PriceRow({ name, unit, onSave }: { name: string; unit: string; onSave: (p: number) => void }) {
  const [v, setV] = useState('');
  return (
    <li class="card">
      <form class="row between" onSubmit={(e) => { e.preventDefault(); const p = parseFloat(v.replace(',', '.')); if (p > 0) { onSave(p); setV(''); } }}>
        <span><strong>{name}</strong> <span class="muted small">pro {unit}</span></span>
        <span class="row">
          <input class="price-input" inputMode="decimal" placeholder="0,00" value={v} onInput={(e) => setV(e.currentTarget.value)} aria-label={`Preis für ${name}`} />
          <span class="muted">€</span>
          <button class="btn small">OK</button>
        </span>
      </form>
    </li>
  );
}
