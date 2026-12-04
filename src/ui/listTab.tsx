import { useEffect, useRef, useState } from 'preact/hooks';
import type { Backend, Household, ItemDoc, User } from '../lib/backend';
import { UNITS, parseShoppingText, qtyStep, type Unit } from '../lib/parser';
import type { SavingsResult, StoreOffer } from '../lib/savings';
import { historyKey } from '../lib/backend';
import { applyPrefs } from '../lib/prefs';
import { ProductSheet } from './productPick';
import { useFeature } from './bausteine';
import { euro, isGenericItem, offerMatchesItem, round2 } from '../lib/savings';
import { forgetSpeechFailed, isIOS, listen, micDenied, preferKeyboard, rememberSpeechFailed, speechDeaf, type Listening } from '../lib/speech';
import { DictateHint } from './dictate';
import { VarietyChips } from './varieties';
import { defaultPack, varietiesFor } from '../lib/varieties';
import { IconCart, IconCheck, IconMic, IconMinus, IconPlus, IconSend, IconTag, IconTrash } from './icons';
import { soonDeal, soonText } from '../lib/upcoming';
import { ShopMode } from './shopMode';
import { FavDeals, SoonCard } from './favDeals';
import { repairItem } from '../lib/products';
import { DueCard, InStoreBanner, RecipeHint, RecipeSheet, WhoChip, recipeFor, useMulti } from './extras';
import { setDone } from '../lib/bought';
import type { RecipeHit } from '../lib/recipes';
import type { ComponentChildren } from 'preact';

const vibrate = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* nicht unterstützt */ } };

interface Props {
  backend: Backend;
  user: User;
  household: Household;
  items: ItemDoc[];
  savings: SavingsResult | null;
  toast: (m: string, undo?: () => void) => void;
  offers: StoreOffer[];
  upcoming?: StoreOffer[];
}

export function ListTab({ backend, user, household, items, savings, toast, offers, upcoming = [] }: Props) {
  const featShop = useFeature('einkaufsmodus');
  const featFav = useFeature('favoriten');
  const featBald = useFeature('baldliste');
  const featFavDeals = useFeature('favhinweis') && featFav;
  const featSoon = useFeature('warten');
  const [shopping, setShopping] = useState(false);
  const showWho = useMulti(household);
  const featRecipe = useFeature('rezept');
  const [recipe, setRecipe] = useState<{ hit: RecipeHit; replace?: string } | null>(null);
  const [recipeHint, setRecipeHint] = useState<{ hit: RecipeHit; name: string } | null>(null);
  const [pickId, setPickId] = useState<string | null>(null);
  const featPick = useFeature('produktwahl');
  const picking = items.find((i) => i.id === pickId) ?? null;
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [live, setLive] = useState('');
  const [dictating, setDictating] = useState('');
  const [suggest, setSuggestRaw] = useState('');
  // Sofort anzeigen, was angetippt wurde (auch bei schnellem Tippen, bevor die Liste zurückmeldet)
  const [barNote, setBarNote] = useState<string | null>(null);
  const setSuggest = (n: string) => { setSuggestRaw(n); setBarNote(null); };
  const [micBlocked, setMicBlocked] = useState(false);
  const featSorts = useFeature('sorten');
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
      else {
        // "Eier" ohne Menge: gleich eine ganze Packung
        const pack = featSorts ? defaultPack(p.name, p.qty, p.unit) : null;
        fresh.push(pack ? { ...p, ...pack } : p);
      }
    }
    const withPrefs = applyPrefs(fresh, household, offers);
    if (fresh.length) await backend.addItems(household.id, user.uid, withPrefs);
    const one = withPrefs.length === 1 && parsed.length === 1 ? withPrefs[0] : null;
    setSuggest(featSorts && one && !one.note && !one.pick && varietiesFor(one.name) ? one.name : '');
    toast(parsed.length === 1 ? `${parsed[0].name} hinzugefügt` : `${parsed.length} Artikel hinzugefügt`);
  };

  const addText = async (raw: string) => {
    const hit = featRecipe ? recipeFor(raw.trim()) : null;
    if (hit?.explicit) { setRecipe({ hit }); return; }
    const parsed = parseShoppingText(raw);
    await add(raw);
    setRecipeHint(hit && parsed.length === 1 ? { hit, name: parsed[0].name } : null);
  };
  const addRecipe = async (list: { name: string; qty: number; unit: Unit }[]) => {
    const replace = recipe?.replace;
    setRecipe(null); setRecipeHint(null);
    if (replace) { const old = open.find((i) => i.name.toLowerCase() === replace.toLowerCase()); if (old) await backend.deleteItems(household.id, [old.id]); }
    const fresh = list.filter((i) => !open.some((o) => o.name.toLowerCase() === i.name.toLowerCase()));
    for (const i of list) { const o = open.find((x) => x.name.toLowerCase() === i.name.toLowerCase() && x.unit === i.unit); if (o) await backend.updateItem(household.id, o.id, { qty: round2(o.qty + i.qty) }); }
    if (fresh.length) await backend.addItems(household.id, user.uid, applyPrefs(fresh, household, offers));
    toast(`${list.length} Zutaten hinzugefügt`);
  };

  const submit = async (e: Event) => {
    e.preventDefault();
    const t = text;
    setText('');
    await addText(t);
  };

  const mic = (direct = false) => {
    if (listening) { recRef.current?.stop(); return; }
    // Diktieren über die Tastatur: sofort im selben Tipp, damit sich die Tastatur öffnet
    if (!direct && (preferKeyboard() || speechDeaf())) { setDictating('Jetzt sprechen'); inputRef.current?.focus(); return; }
    setLive('');
    let blocked = false;
    const fallback = () => { if (blocked) return; setDictating('Bitte über die Tastatur sprechen'); inputRef.current?.focus(); };
    // Gesperrtes Mikrofon: erklären, wie man es freigibt (statt stumm zu bleiben)
    micDenied().then((d) => { if (d) { blocked = true; setMicBlocked(true); setDictating('Mikrofon ist nicht freigegeben'); recRef.current?.stop(); } });
    const r = listen({
      onText: (t) => setLive(t),
      onEnd: (t) => { setListening(false); setLive(''); recRef.current = null; if (t.trim()) { forgetSpeechFailed(); addText(t); } },
      onNothing: () => { setListening(false); setLive(''); recRef.current = null; if (isIOS() && !blocked) rememberSpeechFailed(); fallback(); },
      onError: (m, code) => {
        setListening(false); setLive(''); recRef.current = null;
        if (code === 'not-allowed' || code === 'audio-capture') { blocked = true; setMicBlocked(true); setDictating(code === 'audio-capture' ? 'Kein Mikrofon gefunden' : 'Mikrofon ist nicht freigegeben'); inputRef.current?.focus(); }
        else if (code === 'service-not-allowed' || code === 'network') { if (isIOS()) rememberSpeechFailed(); fallback(); }
        else toast(m);
      },
    });
    if (!r) { fallback(); return; }
    recRef.current = r;
    setListening(true);
  };

  const clearAll = () => {
    const removed = [...items];
    backend.deleteItems(household.id, removed.map((d) => d.id));
    toast(`Liste geleert (${removed.length} Artikel)`, () => backend.restoreItems(household.id, removed));
  };
  const clearDone = () => {
    const removed = [...done];
    backend.deleteItems(household.id, removed.map((d) => d.id));
    toast(`${removed.length} erledigte gelöscht`, () => backend.restoreItems(household.id, removed));
  };
  // Lieber warten? Kommende Angebote, die günstiger sind als heute
  const soonFor = (it: ItemDoc) => {
    if (!featSoon || !upcoming.length || it.pick) return '';
    const a = savings?.analyses.find((x) => x.item.id === it.id);
    const b = a && [...a.bestByStore.values()].sort((x, y) => x.cost - y.cost)[0];
    const d = soonDeal(it, upcoming, b ? b.cost : null, household.selectedStores);
    return d ? soonText(d) : '';
  };

  // Einträge mit früheren Erkennungsfehlern still berichtigen (einmal je Artikel)
  const repaired = useRef(new Set<string>());
  useEffect(() => {
    for (const it of items) {
      if (it.done || repaired.current.has(it.id)) continue;
      repaired.current.add(it.id);
      const fix = repairItem(it);
      if (fix) backend.updateItem(household.id, it.id, fix);
    }
  }, [items]);

  return (
    <div class="tab">
      <header class="topbar">
        <h1>Einkaufsliste</h1>
        <div class="row">
          <span class="muted small">{household.name}</span>
          {featShop && open.length > 0 && (
            <button class="btn primary small shop-start" onClick={() => setShopping(true)} data-testid="shop-start"><IconCart size={18} /> Einkaufen</button>
          )}
        </div>
      </header>
      {shopping && <ShopMode backend={backend} household={household} user={user} items={items} savings={savings} vibrate={vibrate} onClose={() => setShopping(false)} />}

      <form class="addbar" onSubmit={(e) => { setDictating(''); submit(e); }}>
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
      {dictating && <DictateHint text={text} note={dictating} blocked={micBlocked} onClose={() => { setDictating(''); setMicBlocked(false); }} onTryMic={() => { setDictating(''); inputRef.current?.blur(); mic(true); }} />}
      {suggest && (() => {
        const it = open.find((i) => i.name.toLowerCase() === suggest.toLowerCase());
        const v = varietiesFor(suggest);
        if (!it || !v) return null;
        const setNote = (n: string) => { setBarNote(n); backend.updateItem(household.id, it.id, { note: n }); backend.rememberChoice(household.id, it.name, n ? { note: n } : null); };
        return (
          <div class="suggest-bar" data-testid="suggest">
            <div class="row between">
              <strong>{it.name}: welche Sorte?</strong>
              <button class="link" onClick={() => setSuggest('')} aria-label="Vorschlag schließen">Fertig</button>
            </div>
            <VarietyChips v={v} note={barNote ?? it.note ?? ''} onNote={setNote} qty={it.qty} unit={it.unit} onPack={(q, u) => backend.updateItem(household.id, it.id, { qty: q, unit: u })} />
          </div>
        );
      })()}

      {open.length === 0 && done.length === 0 && (
        <div class="empty">
          <p class="big-emoji" aria-hidden="true">🛒</p>
          <p><strong>Die Liste ist leer.</strong></p>
          <p class="muted">Tippe auf das Mikrofon und sag zum Beispiel „zwei Liter Milch, ein Kilo Äpfel und Butter“.</p>
        </div>
      )}

      <InStoreBanner household={household} user={user} />
      {recipeHint && <RecipeHint hit={recipeHint.hit} onClose={() => setRecipeHint(null)} onOpen={() => { setRecipe({ hit: recipeHint.hit, replace: recipeHint.name }); setRecipeHint(null); }} />}
      {recipe && <RecipeSheet hit={recipe.hit} onClose={() => setRecipe(null)} onAdd={addRecipe} />}
      {featBald && <SoonCard backend={backend} household={household} items={items} offers={offers} upcoming={upcoming} />}
      {featFavDeals && <FavDeals backend={backend} user={user} household={household} items={items} offers={offers} upcoming={upcoming} preferStores={household.selectedStores.length ? household.selectedStores : (savings?.plans[0]?.stores ?? [])} toast={toast} />}

      <DueCard household={household} items={items} onAdd={(name, qty, unit) => { backend.addItems(household.id, user.uid, [{ name, qty, unit }]); toast(`${name} hinzugefügt`); }} />

      <ul class="items" aria-label="Offene Artikel">
        {open.map((it) => <ItemRow key={it.id} it={it} backend={backend} hid={household.id} savings={savings} stores={household.selectedStores.length ? household.selectedStores : (savings?.plans[0]?.stores ?? [])} soon={soonFor(it)} offers={offers} onPick={featPick ? () => setPickId(it.id) : undefined} onToggle={(i) => setDone(backend, household, i, !i.done, savings)} extra={showWho ? <WhoChip it={it} household={household} backend={backend} /> : null} />)}
      </ul>

      {done.length > 0 && (
        <section class="done-section">
          <div class="row between">
            <h2 class="small-h">Erledigt ({done.length})</h2>
            <button class="link" onClick={clearDone}>Erledigte löschen</button>
          </div>
          <ul class="items done">
            {done.map((it) => <ItemRow key={it.id} it={it} backend={backend} hid={household.id} savings={null} onToggle={(i) => setDone(backend, household, i, !i.done, savings)} />)}
          </ul>
        </section>
      )}

      {items.length > 1 && <button class="link danger-link clear-all" onClick={clearAll}><IconTrash size={16} /> Zettel leeren</button>}

      {listening && (
        <div class="listening" role="status" aria-live="polite">
          <div class="pulse" />
          <p>{live || 'Ich höre zu …'}</p>
          <button class="btn" onClick={() => recRef.current?.stop()}>Fertig</button>
        </div>
      )}

      {picking && <ProductSheet it={picking} offers={offers} backend={backend} hid={household.id} pref={household.history?.[historyKey(picking.name)]?.pref} onClose={() => setPickId(null)} />}

      <button class={`mic-fab ${listening ? 'active' : ''}`} onClick={() => mic()} aria-label={listening ? 'Aufnahme beenden' : 'Per Sprache hinzufügen'}>
        <IconMic size={30} />
      </button>
    </div>
  );
}

function ItemRow({ it, backend, hid, savings, onPick, soon, stores = [], onToggle, extra, offers = [] }: { it: ItemDoc; backend: Backend; hid: string; savings: SavingsResult | null; onPick?: () => void; soon?: string; stores?: string[]; onToggle: (i: ItemDoc) => void; extra?: ComponentChildren; offers?: StoreOffer[] }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(it.name);
  const analysis = savings?.analyses.find((a) => a.item.id === it.id);
  const best = (() => {
    if (!analysis) return null;
    if (it.pick) { const b = analysis.bestByStore.get(it.pick.store); if (b) return [it.pick.store, b] as const; }
    const chosen = stores.filter((s) => analysis.bestByStore.has(s));
    // Gewählte Geschäfte ohne Angebot: keinen Preis aus einem anderen Laden zeigen (sonst widersprechen sich Liste und Tour)
    if (stores.length && !chosen.length) return null;
    const pool = chosen.length ? chosen.map((s) => [s, analysis.bestByStore.get(s)!] as const) : [...analysis.bestByStore.entries()];
    return pool.sort((x, y) => x[1].cost - y[1].cost)[0] ?? null;
  })();
  const step = qtyStep(it.unit);

  const setQty = (q: number) => backend.updateItem(hid, it.id, { qty: Math.max(step, round2(q)) });

  return (
    <li class={`item ${it.done ? 'is-done' : ''}`} data-testid="item">
      <button class={`check ${it.done ? 'on' : ''}`} aria-label={it.done ? `${it.name} wieder offen` : `${it.name} abhaken`} onClick={() => onToggle(it)}>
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
        {soon && !it.done && <span class="soon" data-testid="soon">⏳ Lieber warten: {soon}</span>}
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
          {best && !it.done && <span class="offer-line" data-testid="offer-title">{best[1].offer.title}</span>}
          {!best && !it.done && offers.length > 0 && (() => {
            // Kein passendes Angebot: zeigen, was es von der Art sonst gibt (deutlich als andere Sorte)
            const alt = isGenericItem(it.name) && !it.note ? null : offers.filter((o) => offerMatchesItem(o, it.name) && (!stores.length || stores.includes(o.store))).sort((a, b) => a.price - b.price)[0];
            return alt
              ? <button class="alt-offer" data-testid="alt-offer" onClick={onPick} disabled={!onPick}>Kein passendes Angebot. Andere Sorte im Angebot: <strong>{alt.title}</strong> · {euro(alt.price)} bei {alt.store}{onPick ? ' ›' : ''}</button>
              : <span class="offer-line" data-testid="no-offer">Gerade nicht im Angebot</span>;
          })()}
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
          {!it.done && extra}
        </div>
      </div>
      <button class="iconbtn ghost" aria-label={`${it.name} löschen`} onClick={() => backend.deleteItems(hid, [it.id])}><IconTrash size={18} /></button>
    </li>
  );
}
