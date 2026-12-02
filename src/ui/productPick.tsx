// "Produkt wählen": genaues Produkt und Geschäft für einen Listenartikel festlegen (optional).
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Backend, ItemDoc, Preference } from '../lib/backend';
import type { StoreOffer } from '../lib/savings';
import { costForOffer, euro, normalize, offerMatchesItem } from '../lib/savings';
import { IconClose } from './icons';
import { VarietyChips } from './varieties';
import { varietiesForAny } from '../lib/varieties';
import { useFeature } from './bausteine';

export function ProductSheet({ it, offers, backend, hid, onClose, pref }: { it: ItemDoc; offers: StoreOffer[]; backend: Backend; hid: string; onClose: () => void; pref?: Preference }) {
  const [store, setStore] = useState('');
  const [q, setQ] = useState('');
  const [note, setNote] = useState(it.note ?? '');
  const featSorts = useFeature('sorten');
  const v = featSorts ? varietiesForAny(it.name) : null;
  const matches = useMemo(
    () => {
      const exact = offers.filter((o) => offerMatchesItem(o, it.name));
      // "Weizen Toast": wenn nichts genau passt, nach dem Grundwort "Toast" suchen
      const head = it.name.trim().split(/\s+/).pop() ?? it.name;
      const list = exact.length ? exact : offers.filter((o) => offerMatchesItem(o, head));
      return list.map((o) => ({ o, cost: costForOffer(it, o) })).sort((a, b) => a.cost - b.cost);
    },
    [offers, it.name, it.qty, it.unit],
  );
  const [detail, setDetail] = useState<StoreOffer | null>(null);
  // Grundpreis-Vergleich: günstigster Preis je kg/l (gleiche Einheit) markieren, auf Wunsch danach sortieren
  const featRef = useFeature('grundpreis');
  const [byRef, setByRef] = useState(false);
  const refUnit = (() => { const c = new Map<string, number>(); for (const m of matches) if (m.o.refPrice && m.o.refUnit) c.set(m.o.refUnit, (c.get(m.o.refUnit) ?? 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]; })();
  const withRef = refUnit ? matches.filter((m) => m.o.refUnit === refUnit && m.o.refPrice) : [];
  const bestRef = featRef && withRef.length > 1 ? Math.min(...withRef.map((m) => m.o.refPrice!)) : null;
  const stores = [...new Set(matches.map((m) => m.o.store))].sort();
  // Eingetragene Sorte/Marke: passende Angebote zuerst
  const noteWords = normalize(note).split(' ').filter((w) => w.length >= 3);
  const fits = (o: StoreOffer) => noteWords.length > 0 && noteWords.some((w) => normalize(`${o.brand ?? ''} ${o.title}`).includes(w));
  const nq = normalize(q);
  const shown = matches.filter((m) => (!store || m.o.store === store) && (!nq || normalize(`${m.o.brand ?? ''} ${m.o.title} ${m.o.packSize ?? ''}`).includes(nq)))
    .sort((a, b) => Number(fits(b.o)) - Number(fits(a.o)) || (byRef && bestRef !== null ? (a.o.refUnit === refUnit && a.o.refPrice ? a.o.refPrice : 1e9) - (b.o.refUnit === refUnit && b.o.refPrice ? b.o.refPrice : 1e9) : 0));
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
          <input value={note} onInput={(e) => setNote(e.currentTarget.value)} placeholder={v ? `z. B. ${v.sorts[0]}${v.brands?.[0] ? `, ${v.brands[0]}` : ''}` : 'z. B. Marke, Sorte oder Größe'} aria-label="Sorte oder Marke" />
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
            {bestRef !== null && (
              <div class="segmented small" role="group" aria-label="Sortieren">
                <button class={!byRef ? 'on' : ''} aria-pressed={!byRef} onClick={() => setByRef(false)}>Günstigster Preis</button>
                <button class={byRef ? 'on' : ''} aria-pressed={byRef} onClick={() => setByRef(true)}>Preis je {refUnit}</button>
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
                    <button class={`pick ${on ? 'on' : ''} ${fits(o) ? 'fits' : ''}`} onClick={() => setDetail(o)} aria-pressed={on} aria-label={`${o.title} bei ${o.store} ansehen`}>
                      {o.image ? <img src={o.image} alt="" loading="lazy" width={48} height={48} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span class="pick-img" />}
                      <span class="pick-main">
                        <strong>{o.title}</strong>
                        {bestRef !== null && o.refUnit === refUnit && o.refPrice === bestRef && <span class="ref-best" data-testid="ref-best">Bester Preis je {refUnit}</span>}
                        <span class="muted small">{o.store}{o.packSize ? ` · ${o.packSize}` : ''}{o.refPrice && o.refUnit ? ` · ${euro(o.refPrice)}/${o.refUnit}` : ''}{o.coupon ? ` · ${o.couponHint ?? 'mit App/Karte'}` : ''}</span>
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
      {detail && <OfferDetail o={detail} cost={costForOffer(it, detail)} qty={it.qty} unit={it.unit} onBack={() => setDetail(null)} onTake={() => { setDetail(null); choose(detail); }} />}
    </div>
  );
}

/** Genaues Angebot: Bild, voller Name, Marke, Packung, Grundpreis, Geschäft, Gültigkeit. */
function OfferDetail({ o, cost, qty, unit, onBack, onTake }: { o: StoreOffer; cost: number; qty: number; unit: string; onBack: () => void; onTake: () => void }) {
  const d = (x?: string) => (x ? new Date(x.slice(0, 10) + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }) : '');
  return (
    <div class="sheet-backdrop top" onClick={(e) => { if (e.target === e.currentTarget) onBack(); }}>
      <div class="sheet offer-detail" role="dialog" aria-modal="true" aria-label={`Angebot ${o.title}`}>
        <div class="row between">
          <button class="link" onClick={onBack}>‹ Zurück</button>
          <span class="muted small">{o.store}</span>
        </div>
        {o.image && <img class="offer-img" src={o.image.replace('/small.', '/large.')} alt={o.title} onError={(e) => { const i = e.currentTarget; if (!i.dataset.f) { i.dataset.f = '1'; i.src = o.image!; } else i.style.display = 'none'; }} />}
        <h2 class="sheet-title">{o.title}</h2>
        <dl class="offer-facts">
          {o.brand && <><dt>Marke / Hersteller</dt><dd>{o.brand}</dd></>}
          {o.packSize && <><dt>Packung</dt><dd>{o.packSize}</dd></>}
          <dt>Preis</dt><dd><strong>{euro(o.price)}</strong>{o.oldPrice ? <> <s class="muted">{euro(o.oldPrice)}</s></> : null}</dd>
          {o.refPrice && o.refUnit && <><dt>Grundpreis</dt><dd>{euro(o.refPrice)} je {o.refUnit}</dd></>}
          {(qty !== 1 || unit !== 'Stk') && <><dt>Für eure Menge ({qty} {unit})</dt><dd>ca. {euro(cost)}</dd></>}
          <dt>Geschäft</dt><dd>{o.store}</dd>
          {(o.from || o.to) && <><dt>Gültig</dt><dd>{o.from ? d(o.from) : ''}{o.to ? ` bis ${d(o.to)}` : ''}</dd></>}
          {o.coupon && <><dt>Hinweis</dt><dd>{o.couponHint ?? 'nur mit App oder Kundenkarte'}</dd></>}
        </dl>
        <button class="btn primary big" onClick={onTake}>Dieses Angebot nehmen</button>
      </div>
    </div>
  );
}

function prefOf(o: StoreOffer | null): Preference {
  return o ? { title: o.title, store: o.store, chain: o.chain } : {};
}
