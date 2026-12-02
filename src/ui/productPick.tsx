// "Produkt wählen": genaues Produkt und Geschäft für einen Listenartikel festlegen (optional).
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Backend, ItemDoc, Preference } from '../lib/backend';
import type { StoreOffer } from '../lib/savings';
import { costForOffer, euro, normalize, offerMatchesItem } from '../lib/savings';
import { IconClose } from './icons';
import { VarietyChips } from './varieties';
import { varietiesFor } from '../lib/varieties';
import { useFeature } from './bausteine';

export function ProductSheet({ it, offers, backend, hid, onClose, pref }: { it: ItemDoc; offers: StoreOffer[]; backend: Backend; hid: string; onClose: () => void; pref?: Preference }) {
  const [store, setStore] = useState('');
  const [q, setQ] = useState('');
  const [note, setNote] = useState(it.note ?? '');
  const featSorts = useFeature('sorten');
  const v = featSorts ? varietiesFor(it.name) : null;
  const matches = useMemo(
    () => offers.filter((o) => offerMatchesItem(o, it.name)).map((o) => ({ o, cost: costForOffer(it, o) })).sort((a, b) => a.cost - b.cost),
    [offers, it.name, it.qty, it.unit],
  );
  const stores = [...new Set(matches.map((m) => m.o.store))].sort();
  const nq = normalize(q);
  const shown = matches.filter((m) => (!store || m.o.store === store) && (!nq || normalize(`${m.o.brand ?? ''} ${m.o.title} ${m.o.packSize ?? ''}`).includes(nq)));
  const close = () => {
    if ((note.trim() || '') !== (it.note ?? '')) {
      backend.updateItem(hid, it.id, { note: note.trim() });
      backend.rememberChoice(hid, it.name, it.pick || note.trim() ? { ...prefOf(it.pick ? offers.find((o) => o.id === it.pick!.offerId) ?? null : null), note: note.trim() || undefined } : null);
    }
    onClose();
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  });
  const choose = (o: StoreOffer | null) => {
    backend.updateItem(hid, it.id, { pick: o ? { offerId: o.id, title: o.title, store: o.store, price: o.price } : null, note: note.trim() });
    // Merken fürs nächste Mal
    backend.rememberChoice(hid, it.name, o || note.trim() ? { ...prefOf(o), note: note.trim() || undefined } : null);
    onClose();
  };

  return (
    <div class="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class="sheet tall" role="dialog" aria-modal="true" aria-label={`Produkt für ${it.name} wählen`}>
        <div class="row between">
          <h2 class="sheet-title">{it.name}: was genau?</h2>
          <button class="iconbtn ghost" aria-label="Schließen" onClick={close}><IconClose /></button>
        </div>
        <label>Sorte oder Marke (optional)
          <input value={note} onInput={(e) => setNote(e.currentTarget.value)} placeholder="z. B. jung, am Stück" aria-label="Sorte oder Marke" />
        </label>
        {v && <VarietyChips v={v} note={note} onNote={setNote} qty={it.qty} unit={it.unit} onPack={(q, u) => backend.updateItem(hid, it.id, { qty: q, unit: u })} />}
        {pref?.title && !it.pick && (
          <p class="small remembered">Letztes Mal: <strong>{pref.title}</strong>{pref.store ? ` bei ${pref.store}` : ''}</p>
        )}
        {matches.length > 0 ? (
          <>
            <p class="muted small">Angebote diese Woche. Tippe eines an, dann rechnet die App mit genau diesem Produkt in diesem Geschäft.</p>
            {matches.length > 6 && <input value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Suchen, z. B. Marke" aria-label="Angebote durchsuchen" />}
            {stores.length > 1 && (
              <div class="chips scroll" role="group" aria-label="Geschäft">
                <button class={`chip ${store ? '' : 'on'}`} onClick={() => setStore('')}>Alle</button>
                {stores.map((s) => <button key={s} class={`chip ${store === s ? 'on' : ''}`} onClick={() => setStore(s)}>{s}</button>)}
              </div>
            )}
            <ul class="picklist">
              {it.pick && (
                <li><button class="pick auto" onClick={() => choose(null)}><span class="pick-main"><strong>Automatisch</strong><span class="muted small">immer das günstigste passende Angebot</span></span></button></li>
              )}
              {shown.map(({ o, cost }) => {
                const on = it.pick?.offerId === o.id && it.pick?.store === o.store;
                return (
                  <li key={o.store + o.id}>
                    <button class={`pick ${on ? 'on' : ''}`} onClick={() => choose(o)} aria-pressed={on}>
                      {o.image ? <img src={o.image} alt="" loading="lazy" width={48} height={48} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span class="pick-img" />}
                      <span class="pick-main">
                        <strong>{o.title}</strong>
                        <span class="muted small">{o.store}{o.packSize ? ` · ${o.packSize}` : ''}{o.coupon ? ` · ${o.couponHint ?? 'mit App/Karte'}` : ''}</span>
                      </span>
                      <span class="pick-price">{euro(cost)}{o.oldPrice ? <s>{euro(o.oldPrice)}</s> : null}</span>
                    </button>
                  </li>
                );
              })}
              {!shown.length && <li class="muted small">Nichts gefunden.</li>}
            </ul>
          </>
        ) : (
          <p class="muted small">Für „{it.name}“ gibt es gerade kein Angebot an euren Orten. Schreib oben einfach dazu, was genau ihr wollt.</p>
        )}
        <button class="btn primary" onClick={close}>Fertig</button>
      </div>
    </div>
  );
}

function prefOf(o: StoreOffer | null): Preference {
  return o ? { title: o.title, store: o.store, chain: o.chain } : {};
}
