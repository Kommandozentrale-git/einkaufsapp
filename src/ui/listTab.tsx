import { useRef, useState } from 'preact/hooks';
import type { Backend, Household, ItemDoc, User } from '../lib/backend';
import { UNITS, parseShoppingText, qtyStep, type Unit } from '../lib/parser';
import type { SavingsResult, StoreOffer } from '../lib/savings';
import { historyKey } from '../lib/backend';
import { applyPrefs } from '../lib/prefs';
import { ProductSheet } from './productPick';
import { useFeature } from './bausteine';
import { euro, round2 } from '../lib/savings';
import { listen, speechSupported, type Listening } from '../lib/speech';
import { IconCheck, IconMic, IconMinus, IconPlus, IconSend, IconTag, IconTrash } from './icons';

interface Props {
  backend: Backend;
  user: User;
  household: Household;
  items: ItemDoc[];
  savings: SavingsResult | null;
  toast: (m: string) => void;
  offers: StoreOffer[];
}

export function ListTab({ backend, user, household, items, savings, toast, offers }: Props) {
  const [pickId, setPickId] = useState<string | null>(null);
  const featPick = useFeature('produktwahl');
  const picking = items.find((i) => i.id === pickId) ?? null;
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [live, setLive] = useState('');
  const recRef = useRef<Listening | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);

  const add = async (raw: string) => {
    const parsed = parseShoppingText(raw);
    if (!parsed.length) return;
    // Gleiche Artikel zusammenführen statt doppelt anzulegen
    const fresh: typeof parsed = [];
    for (const p of parsed) {
      const existing = open.find((i) => i.name.toLowerCase() === p.name.toLowerCase() && i.unit === p.unit);
      if (existing) await backend.updateItem(household.id, existing.id, { qty: round2(existing.qty + p.qty) });
      else fresh.push(p);
    }
    if (fresh.length) await backend.addItems(household.id, user.uid, applyPrefs(fresh, household, offers));
    toast(parsed.length === 1 ? `${parsed[0].name} hinzugefügt` : `${parsed.length} Artikel hinzugefügt`);
  };

  const submit = async (e: Event) => {
    e.preventDefault();
    const t = text;
    setText('');
    await add(t);
  };

  const mic = () => {
    if (listening) { recRef.current?.stop(); return; }
    if (!speechSupported()) {
      inputRef.current?.focus();
      toast('Tippe auf das Mikrofon deiner Tastatur und sprich los.');
      return;
    }
    setLive('');
    const r = listen({
      onText: (t) => setLive(t),
      onEnd: (t) => { setListening(false); setLive(''); recRef.current = null; if (t.trim()) add(t); },
      onError: (m) => { setListening(false); setLive(''); toast(m); },
    });
    if (!r) { inputRef.current?.focus(); toast('Tippe auf das Mikrofon deiner Tastatur und sprich los.'); return; }
    recRef.current = r;
    setListening(true);
  };

  return (
    <div class="tab">
      <header class="topbar">
        <h1>Einkaufsliste</h1>
        <span class="muted small">{household.name}</span>
      </header>

      <form class="addbar" onSubmit={submit}>
        <input
          ref={inputRef}
          name="add"
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
          placeholder="z. B. 2 Liter Milch, Eier und Brot"
          enterkeyhint="done"
          autocomplete="off"
          aria-label="Artikel hinzufügen"
        />
        <button class="iconbtn accent" aria-label="Hinzufügen" disabled={!text.trim()}><IconSend /></button>
      </form>

      {open.length === 0 && done.length === 0 && (
        <div class="empty">
          <p class="big-emoji" aria-hidden="true">🛒</p>
          <p><strong>Die Liste ist leer.</strong></p>
          <p class="muted">Tippe auf das Mikrofon und sag zum Beispiel „zwei Liter Milch, ein Kilo Äpfel und Butter“.</p>
        </div>
      )}

      <ul class="items" aria-label="Offene Artikel">
        {open.map((it) => <ItemRow key={it.id} it={it} backend={backend} hid={household.id} savings={savings} onPick={featPick ? () => setPickId(it.id) : undefined} />)}
      </ul>

      {done.length > 0 && (
        <section class="done-section">
          <div class="row between">
            <h2 class="small-h">Erledigt ({done.length})</h2>
            <button class="link" onClick={() => backend.deleteItems(household.id, done.map((d) => d.id))}>Erledigte löschen</button>
          </div>
          <ul class="items done">
            {done.map((it) => <ItemRow key={it.id} it={it} backend={backend} hid={household.id} savings={null} />)}
          </ul>
        </section>
      )}

      {listening && (
        <div class="listening" role="status" aria-live="polite">
          <div class="pulse" />
          <p>{live || 'Ich höre zu …'}</p>
          <button class="btn" onClick={() => recRef.current?.stop()}>Fertig</button>
        </div>
      )}

      {picking && <ProductSheet it={picking} offers={offers} backend={backend} hid={household.id} pref={household.history?.[historyKey(picking.name)]?.pref} onClose={() => setPickId(null)} />}

      <button class={`mic-fab ${listening ? 'active' : ''}`} onClick={mic} aria-label={listening ? 'Aufnahme beenden' : 'Per Sprache hinzufügen'}>
        <IconMic size={30} />
      </button>
    </div>
  );
}

function ItemRow({ it, backend, hid, savings, onPick }: { it: ItemDoc; backend: Backend; hid: string; savings: SavingsResult | null; onPick?: () => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(it.name);
  const analysis = savings?.analyses.find((a) => a.item.id === it.id);
  const best = analysis && [...analysis.bestByStore.entries()].sort((a, b) => a[1].cost - b[1].cost)[0];
  const step = qtyStep(it.unit);

  const setQty = (q: number) => backend.updateItem(hid, it.id, { qty: Math.max(step, round2(q)) });

  return (
    <li class={`item ${it.done ? 'is-done' : ''}`} data-testid="item">
      <button class={`check ${it.done ? 'on' : ''}`} aria-label={it.done ? `${it.name} wieder offen` : `${it.name} abhaken`} onClick={() => backend.updateItem(hid, it.id, { done: !it.done })}>
        {it.done && <IconCheck size={16} />}
      </button>
      <div class="item-main">
        {editing ? (
          <form onSubmit={(e) => { e.preventDefault(); setEditing(false); if (name.trim()) backend.updateItem(hid, it.id, { name: name.trim() }); }}>
            <input class="inline-edit" value={name} autoFocus onInput={(e) => setName(e.currentTarget.value)} onBlur={() => { setEditing(false); if (name.trim() && name !== it.name) backend.updateItem(hid, it.id, { name: name.trim() }); }} aria-label="Name ändern" />
          </form>
        ) : (
          <button class="item-name" onClick={() => !it.done && setEditing(true)}>{it.name}</button>
        )}
        {(it.note || it.pick) && !it.done && <span class="item-note">{it.pick ? `📌 ${it.pick.title}` : ''}{it.pick && it.note ? ' · ' : ''}{it.note}</span>}
        <div class="item-sub">
        {!it.done && onPick ? (
            <button class={`badge pick-btn ${best ? (best[1].offer.coupon ? 'coupon' : '') : 'choose'}`} onClick={onPick} aria-label={`Produkt für ${it.name} wählen`}>
              {best ? <><IconTag size={13} /> {best[0]} · {euro(best[1].cost)}{best[1].offer.coupon ? ' · mit App/Coupon' : ''} ›</> : 'Sorte wählen ›'}
            </button>
          ) : best && !it.done && (
            <span class={`badge ${best[1].offer.coupon ? 'coupon' : ''}`}>
              <IconTag size={13} /> {best[0]} · {euro(best[1].cost)}{best[1].offer.coupon ? ' · mit App/Coupon' : ''}
            </span>
          )}
          {!it.done && (
            <div class="qty" aria-label="Menge">
              <button class="qbtn" aria-label="weniger" onClick={() => setQty(it.qty - step)}><IconMinus size={16} /></button>
              <span class="qval" data-testid="qty">{it.qty.toLocaleString('de-DE', { maximumFractionDigits: 2 })}</span>
              <select class="unit" aria-label="Einheit" value={it.unit} onChange={(e) => backend.updateItem(hid, it.id, { unit: e.currentTarget.value as Unit })}>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
              <button class="qbtn" aria-label="mehr" onClick={() => setQty(it.qty + step)}><IconPlus size={16} /></button>
            </div>
          )}
        </div>
      </div>
      <button class="iconbtn ghost" aria-label={`${it.name} löschen`} onClick={() => backend.deleteItems(hid, [it.id])}><IconTrash size={18} /></button>
    </li>
  );
}
