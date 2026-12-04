import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Backend, Household, ItemDoc, User } from '../lib/backend';
import { categorize, emojiFor, categoryOrder, CATEGORIES, STARTER, SUGGEST_WORDS } from '../lib/categories';
import { UNITS, formatQty, parseShoppingText, qtyStep, type ParsedItem, type Unit } from '../lib/parser';
import type { SavingsResult, StoreOffer } from '../lib/savings';
import { historyKey } from '../lib/backend';
import { ProductSheet } from './productPick';
import { useFeature } from './bausteine';
import { applyPrefs } from '../lib/prefs';
import { CHAIN_WORDS, FILLER_WORDS, isGenericItem, normalize, offerMatchesItem } from '../lib/savings';
import { euro, evaluatePlan, round2 } from '../lib/savings';
import { forgetSpeechFailed, isIOS, listen, micDenied, preferKeyboard, rememberSpeechFailed, speechDeaf, type Listening } from '../lib/speech';
import { DictateHint } from './dictate';
import { VarietyChips } from './varieties';
import { defaultPack, varietiesFor } from '../lib/varieties';
import { soonDeal, soonText } from '../lib/upcoming';
import { ShopMode } from './shopMode';
import { FavDeals, SoonCard } from './favDeals';
import { repairItem } from '../lib/products';
import { DueCard, InStoreBanner, RecipeHint, RecipeSheet, WhoChip, recipeFor, useMulti } from './extras';
import { setDone } from '../lib/bought';
import type { RecipeHit } from '../lib/recipes';
import type { ComponentChildren } from 'preact';
import { IconCart, IconCheck, IconMic, IconMinus, IconPlus, IconSend, IconTag, IconTrash, IconClose } from './icons';

export type Variant = 'v2' | 'v3';
export type Toast = (msg: string, undo?: () => void) => void;

interface Props {
  backend: Backend;
  user: User;
  household: Household;
  items: ItemDoc[];
  savings: SavingsResult | null;
  toast: Toast;
  variant: Variant;
  online: boolean;
  goSave: () => void;
  offers: StoreOffer[];
  upcoming?: StoreOffer[];
}

const vibrate = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* nicht unterstützt */ } };

export function ListTab({ backend, user, household, items, savings, toast, variant, online, goSave, offers, upcoming = [] }: Props) {
  const featSoon = useFeature('warten');
  const featShop = useFeature('einkaufsmodus');
  const featFav = useFeature('favoriten');
  const featBald = useFeature('baldliste');
  const featFavDeals = useFeature('favhinweis') && featFav;
  const [shopping, setShopping] = useState(false);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [live, setLive] = useState('');
  const [showDone, setShowDone] = useState(variant === 'v3');
  const [editId, setEditId] = useState<string | null>(null);
  const [pickId, setPickId] = useState<string | null>(null);
  const [dictating, setDictating] = useState('');
  const [suggest, setSuggestRaw] = useState('');
  // Sofort anzeigen, was angetippt wurde (auch bei schnellem Tippen, bevor die Liste zurückmeldet)
  const [barNote, setBarNote] = useState<string | null>(null);
  const setSuggest = (n: string) => { setSuggestRaw(n); setBarNote(null); };
  const [micBlocked, setMicBlocked] = useState(false);
  const featSorts = useFeature('sorten');
  const featPick = useFeature('produktwahl');
  const featQuick = useFeature('schnell');
  const recRef = useRef<Listening | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Kacheln: Abgehaktes bleibt kurz mit grünem Haken stehen, statt sofort zu verschwinden
  const [linger, setLinger] = useState<Set<string>>(new Set());
  const open = items.filter((i) => !i.done || linger.has(i.id));
  const done = items.filter((i) => i.done && !linger.has(i.id));
  const multi = household.members.length > 1;
  const showWho = useMulti(household);
  const featRecipe = useFeature('rezept');
  const [recipe, setRecipe] = useState<{ hit: RecipeHit; replace?: string } | null>(null);
  const [recipeHint, setRecipeHint] = useState<{ hit: RecipeHit; name: string } | null>(null);

  const add = async (parsed: ParsedItem[]) => {
    if (!parsed.length) return;
    vibrate();
    // Doppelte im selben Satz zusammenfassen ("Milch und 2 Milch" = 3 Milch)
    const merged: ParsedItem[] = [];
    for (const p of parsed) {
      const m = merged.find((x) => x.name.toLowerCase() === p.name.toLowerCase());
      if (m && m.unit === p.unit) m.qty = round2(m.qty + p.qty);
      else if (!m) merged.push({ ...p });
    }
    parsed = merged;
    const fresh: ParsedItem[] = [];
    let already = 0;
    for (const p of parsed) {
      const existing = open.find((i) => i.name.toLowerCase() === p.name.toLowerCase() && i.unit === p.unit);
      const sameName = open.find((i) => i.name.toLowerCase() === p.name.toLowerCase());
      if (existing) await backend.updateItem(household.id, existing.id, { qty: round2(existing.qty + p.qty) });
      else if (sameName) {
        // Steht schon drauf, aber in anderer Einheit: ohne Mengenangabe nichts verdoppeln, sonst die neue Menge übernehmen
        if (!(p.qty === 1 && p.unit === 'Stk')) await backend.updateItem(household.id, sameName.id, { qty: p.qty, unit: p.unit });
        else already++;
      } else {
        // Bereits abgehakt? Dann wieder auf die Liste holen statt doppelt anzulegen
        const old = done.find((i) => i.name.toLowerCase() === p.name.toLowerCase());
        if (old) await backend.updateItem(household.id, old.id, { done: false, qty: p.qty, unit: p.unit });
        else {
          // "Eier" ohne Menge: gleich eine ganze Packung
          const pack = featSorts ? defaultPack(p.name, p.qty, p.unit) : null;
          fresh.push(pack ? { ...p, ...pack } : p);
        }
      }
    }
    // Gelernt: was ihr bei diesem Artikel zuletzt genau gewählt habt, wieder übernehmen
    const withPrefs = applyPrefs(fresh, household, offers);
    if (fresh.length) await backend.addItems(household.id, user.uid, withPrefs);
    // Vorschlag: welche Sorte/Marke? (nur bei einem neuen Artikel ohne gemerkte Wahl)
    const one = withPrefs.length === 1 && parsed.length === 1 ? withPrefs[0] : null;
    setSuggest(featSorts && one && !one.note && !one.pick && varietiesFor(one.name) ? one.name : '');
    backend.recordHistory(household.id, parsed);
    toast(parsed.length === 1 && already ? `${parsed[0].name} steht schon auf der Liste` : parsed.length === 1 ? `${parsed[0].name} hinzugefügt` : `${parsed.length} Artikel hinzugefügt`);
  };

  // Rezept erkannt? „Lasagne für 6“ öffnet gleich die Zutaten, „Lasagne“ allein kommt auf die Liste mit Hinweis
  const addText = async (raw: string) => {
    const hit = featRecipe ? recipeFor(raw.trim()) : null;
    if (hit?.explicit) { setRecipe({ hit }); return; }
    const parsed = parseShoppingText(raw);
    await add(parsed);
    setRecipeHint(hit && parsed.length === 1 ? { hit, name: parsed[0].name } : null);
  };
  const addRecipe = async (list: { name: string; qty: number; unit: Unit }[]) => {
    const replace = recipe?.replace;
    setRecipe(null); setRecipeHint(null);
    if (replace) { const old = open.find((i) => i.name.toLowerCase() === replace.toLowerCase()); if (old) await backend.deleteItems(household.id, [old.id]); }
    await add(list.map((i) => ({ ...i })) as ParsedItem[]);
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
    if (!direct && (preferKeyboard() || speechDeaf())) { vibrate(20); setDictating('Jetzt sprechen'); inputRef.current?.focus(); return; }
    vibrate(20);
    setLive('');
    let blocked = false;
    const fallback = () => { if (blocked) return; setDictating('Bitte über die Tastatur sprechen'); inputRef.current?.focus(); };
    // Gesperrtes Mikrofon: erklären, wie man es freigibt (statt stumm zu bleiben)
    micDenied().then((d) => { if (d) { blocked = true; setMicBlocked(true); setDictating('Mikrofon ist nicht freigegeben'); recRef.current?.stop(); } });
    const r = listen({
      onText: (t) => setLive(t),
      onEnd: (t) => { setListening(false); setLive(''); recRef.current = null; if (t.trim()) { forgetSpeechFailed(); addText(t); } },
      onNothing: () => {
        setListening(false); setLive(''); recRef.current = null;
        // Auf dem iPhone bleibt die Browser-Spracherkennung oft stumm: ab jetzt direkt die Tastatur nutzen
        if (isIOS() && !blocked) rememberSpeechFailed();
        fallback();
      },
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

  const remove = (it: ItemDoc) => {
    vibrate();
    backend.deleteItems(household.id, [it.id]);
    toast(`${it.name} gelöscht`, () => backend.restoreItems(household.id, [it]));
  };
  const toggle = (it: ItemDoc) => {
    vibrate();
    setDone(backend, household, it, !it.done, savings);
    if (!it.done && variant === 'v3') {
      setLinger((s) => new Set(s).add(it.id));
      setTimeout(() => setLinger((s) => { const n = new Set(s); n.delete(it.id); return n; }), 2500);
    }
    if (!it.done && variant === 'v3') toast(`${it.name} im Wagen`, () => setDone(backend, household, { ...it, done: true }, false, savings));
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

  // Gruppiert nach Warengruppe in Supermarkt-Reihenfolge
  const groups = (() => {
    const m = new Map<string, ItemDoc[]>();
    for (const it of open) {
      const c = categorize(it.name).id;
      if (!m.has(c)) m.set(c, []);
      m.get(c)!.push(it);
    }
    return [...m.entries()].sort((a, b) => categoryOrder(a[0]) - categoryOrder(b[0]));
  })();

  // Kein passendes Angebot: zeigen, was es von der Art sonst gibt (deutlich als andere Sorte)
  const altFor = (it: ItemDoc): StoreOffer | null | undefined => {
    if (!offers.length || it.done || bestFor(it)) return undefined;
    if (isGenericItem(it.name) && !it.note) return null;
    const shops = household.selectedStores;
    return offers.filter((o) => offerMatchesItem(o, it.name) && (!shops.length || shops.includes(o.store))).sort((a, b) => a.price - b.price)[0] ?? null;
  };
  const bestFor = (it: ItemDoc) => {
    const a = savings?.analyses.find((x) => x.item.id === it.id);
    if (!a) return null;
    // Fest gewähltes Produkt: genau dieses zeigen
    if (it.pick) { const b = a.bestByStore.get(it.pick.store); if (b) return [it.pick.store, b] as const; }
    // Wenn Geschäfte gewählt sind, das Angebot dort zeigen
    // Ohne eigene Wahl gelten die Geschäfte des Sparvorschlags (wie oben in der Summe und unter „Sparen“)
    const shops = household.selectedStores.length ? household.selectedStores : (savings?.plans[0]?.stores ?? []);
    const chosen = shops.filter((s) => a.bestByStore.has(s));
    // Gewählte Geschäfte ohne Angebot: keinen Preis aus einem anderen Laden zeigen (sonst widersprechen sich Liste und Tour)
    if (shops.length && !chosen.length) return null;
    const pool = chosen.length ? chosen.map((s) => [s, a.bestByStore.get(s)!] as const) : [...a.bestByStore.entries()];
    return pool.sort((x, y) => x[1].cost - y[1].cost)[0] ?? null;
  };

  // Lieber warten? Kommende Angebote, die günstiger sind als heute
  const soonFor = (it: ItemDoc) => {
    if (!featSoon || !upcoming.length || it.pick) return '';
    const b = bestFor(it);
    const d = soonDeal(it, upcoming, b ? b[1].cost : null, household.selectedStores);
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

  const plan = savings && (household.selectedStores.length ? evaluatePlan(household.selectedStores, savings.analyses) : savings.plans[0]);
  const edit = items.find((i) => i.id === editId) ?? null;
  const picking = items.find((i) => i.id === pickId) ?? null;

  return (
    <div class={`tab list-${variant}`}>
      <header class="topbar row between">
        <div>
          <h1>Einkaufsliste</h1>
          <span class="muted small">{household.name}</span>
        </div>
        <div class="row head-actions">
          <span class={`sync ${online ? 'on' : 'off'}`} role="status" aria-label={online ? 'Verbunden' : 'Offline'}>
            <span class="dot" />{online ? 'Live' : 'Offline'}
          </span>
          {featShop && open.length > 0 && (
            <button class="btn primary small shop-start" onClick={() => setShopping(true)} data-testid="shop-start"><IconCart size={18} /> Einkaufen</button>
          )}
        </div>
      </header>

      {open.length > 0 && !(plan && plan.total > 0) && (
        <div class="summary" data-testid="summary">
          <span><strong>{open.length}</strong> Artikel</span>
          <span class="muted small">{!offers.length ? 'Angebote werden geladen …' : 'Für diese Artikel gerade kein passendes Angebot'}</span>
        </div>
      )}
      {open.length > 0 && plan && plan.total > 0 && (
        <button class="summary" onClick={goSave} data-testid="summary">
          <span><strong>{open.length}</strong> {open.length === 1 ? 'Artikel' : 'Artikel'}</span>
          <span>ca. <strong>{euro(plan.total)}</strong>{(() => { const n = open.filter((i) => plan.assignment.get(i.id)).length; return n < open.length ? <span class="muted small"> · {open.length - n} ohne bekannten Preis</span> : null; })()}</span>
          {plan.savings > 0 && <span class="save">{euro(plan.savings)} gespart</span>}
        </button>
      )}

      {shopping && <ShopMode backend={backend} household={household} user={user} items={items} savings={savings} vibrate={vibrate} onClose={() => setShopping(false)} />}
      <InStoreBanner household={household} user={user} />

      <AddBar inputRef={inputRef} text={text} setText={setText} onSubmit={(e: Event) => { setDictating(''); submit(e); }} household={household} openNames={open.map((i) => i.name.toLowerCase())} />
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

      {recipeHint && <RecipeHint hit={recipeHint.hit} onClose={() => setRecipeHint(null)} onOpen={() => { setRecipe({ hit: recipeHint.hit, replace: recipeHint.name }); setRecipeHint(null); }} />}
      {recipe && <RecipeSheet hit={recipe.hit} onClose={() => setRecipe(null)} onAdd={addRecipe} />}
      {featBald && <SoonCard backend={backend} household={household} items={items} offers={offers} upcoming={upcoming} />}
      {featFavDeals && <FavDeals backend={backend} user={user} household={household} items={items} offers={offers} upcoming={upcoming} preferStores={household.selectedStores.length ? household.selectedStores : (savings?.plans[0]?.stores ?? [])} toast={toast} />}
      <DueCard household={household} items={items} onAdd={(name, qty, unit) => add([{ name, qty, unit } as ParsedItem])} />

      {featQuick && <QuickChips household={household} openNames={new Set(open.map((i) => i.name.toLowerCase()))} onAdd={(p) => add([p])} />}

      {open.length === 0 && (
        <div class="empty">
          <p class="big-emoji" aria-hidden="true">🛒</p>
          <p><strong>Die Liste ist leer.</strong></p>
          <p class="muted">Tippe auf das Mikrofon und sag zum Beispiel „zwei Liter Milch, ein Kilo Äpfel und Butter“.</p>
        </div>
      )}

      {groups.map(([cat, list]) => {
        const c = CATEGORIES.find((x) => x.id === cat)!;
        return (
          <section class="group" key={cat} aria-label={c.name}>
            <h2 class="group-h"><span aria-hidden="true">{c.emoji}</span> {c.name}</h2>
            {variant === 'v2' ? (
              <ul class="items">
                {list.map((it) => <ItemRow key={it.id} it={it} backend={backend} hid={household.id} best={bestFor(it)} alt={altFor(it)} soon={soonFor(it)} onPick={featPick ? () => setPickId(it.id) : undefined} onToggle={toggle} onRemove={remove} who={multi && !showWho ? household.memberNames[it.addedBy] : undefined} extra={showWho ? <WhoChip it={it} household={household} backend={backend} /> : null} />)}
              </ul>
            ) : (
              <ul class="tiles">
                {list.map((it) => <Tile key={it.id} it={it} best={bestFor(it)} soon={soonFor(it)} onToggle={toggle} onEdit={() => setEditId(it.id)} whoName={showWho && it.who ? household.memberNames[it.who] : undefined} />)}
              </ul>
            )}
          </section>
        );
      })}

      {done.length > 0 && (
        <section class="done-section">
          <div class="row between">
            <button class="link left" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
              {variant === 'v3' ? 'Zuletzt gekauft' : 'Im Wagen'} ({done.length}) {showDone ? '▴' : '▾'}
            </button>
            <button class="link" onClick={clearDone}>Erledigte löschen</button>
          </div>
          {showDone && (variant === 'v2' ? (
            <ul class="items done">
              {done.map((it) => <ItemRow key={it.id} it={it} backend={backend} hid={household.id} best={null} onToggle={toggle} onRemove={remove} />)}
            </ul>
          ) : (
            <ul class="tiles done">
              {done.map((it) => <Tile key={it.id} it={it} best={null} onToggle={toggle} onEdit={() => setEditId(it.id)} />)}
            </ul>
          ))}
        </section>
      )}
      {items.length > 1 && <button class="link danger-link clear-all" onClick={clearAll}><IconTrash size={16} /> Zettel leeren</button>}

      {listening && (
        <div class="listening" role="status" aria-live="polite">
          <div class="pulse" />
          <div class="listen-body">
            <p>{live ? 'Ich habe verstanden:' : 'Ich höre zu …'}</p>
            {live && (
              <div class="chips preview">
                {parseShoppingText(live).map((p, i) => <span class="chip on" key={i}>{p.qty !== 1 || p.unit !== 'Stk' ? `${formatQty(p.qty, p.unit)} ` : ''}{p.name}</span>)}
              </div>
            )}
          </div>
          <button class="btn" onClick={() => recRef.current?.stop()}>Fertig</button>
        </div>
      )}

      {edit && <EditSheet extra={<>{showWho ? <WhoChip it={edit} household={household} backend={backend} /> : null}{featFav && <button class="chip" onClick={() => { backend.addFavorite(household.id, { name: edit.note && !edit.note.includes('·') ? `${edit.note} ${edit.name}` : edit.name, addedBy: user.uid, createdAt: Date.now() }); toast(`${edit.name} bei den Favoriten gemerkt`); }}>⭐ Zu den Favoriten</button>}</>} it={edit} backend={backend} hid={household.id} best={bestFor(edit)} canPick={featPick} onPick={() => { setEditId(null); setPickId(edit.id); }} onClose={() => setEditId(null)} onRemove={(it) => { setEditId(null); remove(it); }} />}
      {picking && <ProductSheet it={picking} offers={offers} backend={backend} hid={household.id} pref={household.history?.[historyKey(picking.name)]?.pref} onClose={() => setPickId(null)} />}

      <button class={`mic-fab ${listening ? 'active' : ''}`} onClick={() => mic()} aria-label={listening ? 'Aufnahme beenden' : 'Per Sprache hinzufügen'}>
        <IconMic size={30} />
      </button>
    </div>
  );
}

function AddBar({ inputRef, text, setText, onSubmit, household, openNames }: {
  inputRef: preact.RefObject<HTMLInputElement>; text: string; setText: (s: string) => void; onSubmit: (e: Event) => void; household: Household; openNames: string[];
}) {
  const [focus, setFocus] = useState(false);
  const last = text.split(/,|\sund\s/).pop()!.trim().toLowerCase();
  const prefix = text.slice(0, text.length - text.split(/,|\sund\s/).pop()!.trimStart().length);
  const suggestions = useMemo(() => {
    if (last.length < 2) return [];
    const hist = Object.values(household.history ?? {}).sort((a, b) => b.n - a.n).map((h) => h.name);
    const pool = [...new Set([...hist, ...SUGGEST_WORDS])];
    return pool.filter((w) => w.toLowerCase().startsWith(last) && w.toLowerCase() !== last && !openNames.includes(w.toLowerCase())).slice(0, 4);
  }, [last, household.history]);

  return (
    <div class="addwrap">
      <form class="addbar" onSubmit={onSubmit}>
        <input
          ref={inputRef}
          name="add"
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 150)}
          placeholder="Was brauchst du?"
          enterkeyhint="done"
          autocomplete="off"
          aria-label="Artikel hinzufügen"
        />
        <button class="iconbtn accent" aria-label="Hinzufügen" disabled={!text.trim()}><IconSend /></button>
      </form>
      {focus && suggestions.length > 0 && (
        <ul class="suggest" role="listbox" aria-label="Vorschläge">
          {suggestions.map((s) => (
            <li key={s}><button type="button" role="option" onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(prefix + s); inputRef.current?.focus(); }}>{s}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function QuickChips({ household, openNames, onAdd }: { household: Household; openNames: Set<string>; onAdd: (p: ParsedItem) => void }) {
  // Früher zusammengeklebte Sprach-Einträge („Semmelbrösel Pommes Gewürz Kartoffeln“) nicht als einen Artikel anbieten
  const hist = Object.values(household.history ?? {}).filter((h) => h.name.split(' ').length < 3 || parseShoppingText(h.name).length < 2).sort((a, b) => b.n - a.n || b.t - a.t);
  const base: ParsedItem[] = hist.length >= 6
    ? hist.map((h) => ({ name: h.name, qty: h.qty || 1, unit: h.unit || 'Stk' }))
    : [...hist.map((h) => ({ name: h.name, qty: h.qty || 1, unit: h.unit || 'Stk' as Unit })), ...STARTER.map((n) => ({ name: n, qty: 1, unit: 'Stk' as Unit }))];
  const seen = new Set<string>();
  const chips = base.filter((p) => { const k = p.name.toLowerCase(); if (seen.has(k) || openNames.has(k) || CHAIN_WORDS.has(normalize(p.name).replace(/ /g, '')) || FILLER_WORDS.has(normalize(p.name))) return false; seen.add(k); return true; }).slice(0, 12);
  if (!chips.length) return null;
  return (
    <div class="quick" aria-label={hist.length ? 'Oft gekauft' : 'Schnell hinzufügen'}>
      <span class="quick-label">{hist.length ? 'Oft gekauft' : 'Schnell hinzufügen'}</span>
      <div class="quick-row">
        {chips.map((p) => (
          <button key={p.name} class="qchip" onClick={() => onAdd(p)} aria-label={`${p.name} hinzufügen`}>
            <span aria-hidden="true">{emojiFor(p.name)}</span> {p.name}
          </button>
        ))}
      </div>
    </div>
  );
}

type Best = readonly [string, { cost: number; offer: { coupon?: boolean; couponHint?: string; title: string } }] | null;

function OfferBadge({ best }: { best: Best }) {
  if (!best) return null;
  return (
    <span class={`badge ${best[1].offer.coupon ? 'coupon' : ''}`} title={best[1].offer.title}>
      <IconTag size={13} /> {best[0]} · {euro(best[1].cost)}{best[1].offer.coupon ? ` · ${best[1].offer.couponHint ?? 'mit App/Coupon'}` : ''}
    </span>
  );
}

function ItemRow({ it, backend, hid, best, onToggle, onRemove, who, onPick, soon, extra, alt }: {
  it: ItemDoc; backend: Backend; hid: string; best: Best; soon?: string; alt?: StoreOffer | null; onToggle: (i: ItemDoc) => void; onRemove: (i: ItemDoc) => void; who?: string; onPick?: () => void; extra?: ComponentChildren;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(it.name);
  useEffect(() => setName(it.name), [it.name]);
  const step = qtyStep(it.unit);
  const setQty = (q: number) => backend.updateItem(hid, it.id, { qty: Math.max(step, round2(q)) });
  const save = () => { setEditing(false); if (name.trim() && name.trim() !== it.name) backend.updateItem(hid, it.id, { name: name.trim() }); };

  return (
    <li class={`item ${it.done ? 'is-done' : ''}`} data-testid="item">
      <button class={`check ${it.done ? 'on' : ''}`} aria-label={it.done ? `${it.name} wieder offen` : `${it.name} abhaken`} onClick={() => onToggle(it)}>
        {it.done && <IconCheck size={16} />}
      </button>
      <div class="item-main">
        {editing ? (
          <form onSubmit={(e) => { e.preventDefault(); save(); }}>
            <input class="inline-edit" value={name} autoFocus onInput={(e) => setName(e.currentTarget.value)} onBlur={save} aria-label="Name ändern" />
          </form>
        ) : (
          <button class="item-name" onClick={() => !it.done && setEditing(true)}>{it.name}</button>
        )}
        {(it.note || it.pick) && <span class="item-note">{it.pick ? `📌 ${it.pick.title}` : ''}{it.pick && it.note ? ' · ' : ''}{it.note}</span>}
        {soon && !it.done && <span class="soon" data-testid="soon">⏳ Lieber warten: {soon}</span>}
        {!it.done && (
          <div class="item-sub">
            <div class="qty" aria-label="Menge">
              <button class="qbtn" aria-label="weniger" onClick={() => setQty(it.qty - step)}><IconMinus size={16} /></button>
              <span class="qval" data-testid="qty">{it.qty.toLocaleString('de-DE', { maximumFractionDigits: 2 })}</span>
              <select class="unit" aria-label="Einheit" value={it.unit} onChange={(e) => backend.updateItem(hid, it.id, { unit: e.currentTarget.value as Unit })}>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
              <button class="qbtn" aria-label="mehr" onClick={() => setQty(it.qty + step)}><IconPlus size={16} /></button>
            </div>
            {onPick ? (
              <button class={`badge pick-btn ${best ? (best[1].offer.coupon ? 'coupon' : '') : 'choose'}`} onClick={onPick} aria-label={`Produkt für ${it.name} wählen`}>
                {best ? <><IconTag size={13} /> {best[0]} · {euro(best[1].cost)}{best[1].offer.coupon ? ` · ${best[1].offer.couponHint ?? 'mit App/Coupon'}` : ''} ›</> : 'Sorte wählen ›'}
              </button>
            ) : <OfferBadge best={best} />}
            {best && <span class="offer-line" data-testid="offer-title">{best[1].offer.title}</span>}
            {!best && alt !== undefined && (alt
              ? <button class="alt-offer" data-testid="alt-offer" onClick={onPick} disabled={!onPick}>Kein passendes Angebot. Andere Sorte im Angebot: <strong>{alt.title}</strong> · {euro(alt.price)} bei {alt.store}{onPick ? ' ›' : ''}</button>
              : <span class="offer-line" data-testid="no-offer">Gerade nicht im Angebot</span>)}
            {who && <span class="who" title={`hinzugefügt von ${who}`} aria-label={`von ${who}`}>{who.slice(0, 1).toUpperCase()}</span>}
            {extra}
          </div>
        )}
      </div>
      <button class="iconbtn ghost" aria-label={`${it.name} löschen`} onClick={() => onRemove(it)}><IconTrash size={18} /></button>
    </li>
  );
}

function Tile({ it, best, onToggle, onEdit, soon, whoName }: { it: ItemDoc; best: Best; soon?: string; onToggle: (i: ItemDoc) => void; onEdit: () => void; whoName?: string }) {
  const showQty = it.qty !== 1 || it.unit !== 'Stk';
  // Antippen öffnet Menge/Sorte; abgehakt wird über den Kreis (vorher verschwand der Artikel beim Antippen)
  return (
    <li class={`tile ${it.done ? 'is-done' : ''} ${best ? 'has-offer' : ''}`} data-testid="item">
      <button class="tile-main" onClick={() => (it.done ? onToggle(it) : onEdit())} aria-label={it.done ? `${it.name} wieder offen` : `${it.name} bearbeiten`}>
        <span class="tile-emoji" aria-hidden="true">{emojiFor(it.name)}</span>
        <span class="item-name">{it.name}</span>
        <span class="tile-qty" data-testid="qty" aria-hidden={!showQty}>{showQty ? formatQty(it.qty, it.unit) : ''}</span>
        {(it.note || it.pick) && !it.done && <span class="tile-note">{it.pick ? `📌 ${it.pick.title}` : it.note}</span>}
 {whoName && !it.done && <span class="tile-who">👤 {whoName}</span>}
        {soon && !it.done && <span class="tile-soon" data-testid="soon" title={soon}>⏳ {soon.split(' bei ')[0]}</span>}
        {best && !it.done && <span class={`tile-price ${best[1].offer.coupon ? 'coupon' : ''}`}>{euro(best[1].cost)}</span>}
      </button>
      <button class={`tile-check ${it.done ? 'on' : ''}`} onClick={() => onToggle(it)} aria-label={it.done ? `${it.name} ist abgehakt` : `${it.name} abhaken`} aria-pressed={it.done}><IconCheck size={16} /></button>
    </li>
  );
}

function EditSheet({ it, backend, hid, onClose, onRemove, onPick, best, canPick, extra }: { it: ItemDoc; backend: Backend; hid: string; onClose: () => void; onRemove: (i: ItemDoc) => void; onPick: () => void; best: Best; canPick: boolean; extra?: ComponentChildren }) {
  const [name, setName] = useState(it.name);
  const step = qtyStep(it.unit);
  const setQty = (q: number) => backend.updateItem(hid, it.id, { qty: Math.max(step, round2(q)) });
  const close = () => { if (name.trim() && name.trim() !== it.name) backend.updateItem(hid, it.id, { name: name.trim() }); onClose(); };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  });
  return (
    <div class="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={`${it.name} bearbeiten`}>
        <div class="row between">
          <span class="tile-emoji" aria-hidden="true">{emojiFor(it.name)}</span>
          <button class="iconbtn ghost" aria-label="Schließen" onClick={close}><IconClose /></button>
        </div>
        <label>Name<input value={name} onInput={(e) => setName(e.currentTarget.value)} aria-label="Name ändern" /></label>
        <div class="qty big" aria-label="Menge">
          <button class="qbtn" aria-label="weniger" onClick={() => setQty(it.qty - step)}><IconMinus /></button>
          <span class="qval">{it.qty.toLocaleString('de-DE', { maximumFractionDigits: 2 })}</span>
          <select class="unit" aria-label="Einheit" value={it.unit} onChange={(e) => backend.updateItem(hid, it.id, { unit: e.currentTarget.value as Unit })}>
            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
          <button class="qbtn" aria-label="mehr" onClick={() => setQty(it.qty + step)}><IconPlus /></button>
        </div>
        {canPick && <button class="btn pickrow" onClick={() => { if (name.trim() && name.trim() !== it.name) backend.updateItem(hid, it.id, { name: name.trim() }); onPick(); }}>
          <span class="pick-main"><strong>Produkt & Geschäft wählen</strong><span class="muted small">{it.pick ? `📌 ${it.pick.title} · ${it.pick.store}` : it.note ? it.note : best ? `günstigstes: ${best[0]} · ${euro(best[1].cost)}` : 'optional: Sorte oder Marke'}</span></span> ›
        </button>}
        {extra && <div class="row"><span class="muted small">Wer holt es?</span>{extra}</div>}
        <div class="row">
          <button class="btn danger-outline" onClick={() => onRemove(it)}><IconTrash size={18} /> Löschen</button>
          <button class="btn primary grow" onClick={close}>Fertig</button>
        </div>
      </div>
    </div>
  );
}
