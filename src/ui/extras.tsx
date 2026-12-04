// Oberflächen der zuschaltbaren Bausteine: Rezept → Zutaten, Nachkauf, Budget, Wer holt was, im Laden, Umweg, Kundenkarten.
// Jede Komponente zeigt sich nur, wenn ihr Baustein an ist und es etwas zu zeigen gibt.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Backend, Household, ItemDoc, User } from '../lib/backend';
import { dueItems, monthKey } from '../lib/bought';
import { CARD_NAMES, drawCode, guessFormat, loadCards, readCard, saveCards, type LoyaltyCard } from '../lib/cards';
import { formatQty } from '../lib/parser';
import { recipeFor, scaleIngredients, type RecipeHit } from '../lib/recipes';
import { euro, evaluatePlan, round2, type SavingsResult } from '../lib/savings';
import { loadStoresFile } from '../lib/offers';
import { useFeature } from './bausteine';
import { IconCamera, IconClose, IconMinus, IconPlus } from './icons';
import { ReceiptCard } from './receiptCard';
import { loadBonPhoto, localMonth, monthSummary, type Bon } from '../lib/bons';
import { CATEGORIES, byId } from '../lib/categories';
import { historyKey } from '../lib/backend';

/* ---------- Rezept → Zutaten ---------- */

export { recipeFor };

export function RecipeSheet({ hit, onAdd, onClose }: { hit: RecipeHit; onAdd: (items: { name: string; qty: number; unit: ItemDoc['unit'] }[]) => void; onClose: () => void }) {
  const [persons, setPersons] = useState(hit.persons);
  const list = useMemo(() => scaleIngredients(hit.recipe, persons), [hit.recipe, persons]);
  const [off, setOff] = useState<Set<string>>(() => new Set(hit.recipe.items.filter((i) => i.pantry).map((i) => i.name)));
  const chosen = list.filter((i) => !off.has(i.name));
  const flip = (n: string) => setOff((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });
  return (
    <div class="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="sheet tall" role="dialog" aria-modal="true" aria-label={`Zutaten für ${hit.recipe.name}`}>
        <div class="row between">
          <h2 class="sheet-title">{hit.recipe.name}</h2>
          <button class="iconbtn ghost" aria-label="Schließen" onClick={onClose}><IconClose /></button>
        </div>
        <div class="row between">
          <span>Für wie viele?</span>
          <div class="qty" aria-label="Personen">
            <button class="qbtn" aria-label="weniger Personen" onClick={() => setPersons(Math.max(1, persons - 1))}><IconMinus size={16} /></button>
            <span class="qval" data-testid="persons">{persons}</span>
            <button class="qbtn" aria-label="mehr Personen" onClick={() => setPersons(Math.min(30, persons + 1))}><IconPlus size={16} /></button>
          </div>
        </div>
        <p class="muted small">Was ihr schon im Haus habt, einfach abwählen.</p>
        <ul class="ing-list">
          {list.map((i) => (
            <li key={i.name}>
              <label><input type="checkbox" checked={!off.has(i.name)} onChange={() => flip(i.name)} /> {i.name}<span class="muted small">{i.pantry ? 'meist im Haus' : formatQty(i.qty, i.unit)}</span></label>
            </li>
          ))}
        </ul>
        <button class="btn primary big" disabled={!chosen.length} onClick={() => onAdd(chosen.map((i) => ({ name: i.name, qty: i.qty, unit: i.unit })))}>
          {chosen.length} Zutaten auf die Liste
        </button>
      </div>
    </div>
  );
}

/** Kleiner Hinweis nach dem Hinzufügen von z. B. „Lasagne“: vielleicht die Zutaten? */
export function RecipeHint({ hit, onOpen, onClose }: { hit: RecipeHit; onOpen: () => void; onClose: () => void }) {
  return (
    <div class="extra-card soft" data-testid="recipe-hint">
      <div class="row between">
        <span>🍳 <strong>{hit.recipe.name}</strong> kochen? Zutaten auf die Liste setzen.</span>
        <button class="iconbtn ghost" aria-label="Hinweis schließen" onClick={onClose}><IconClose size={18} /></button>
      </div>
      <button class="btn small primary" onClick={onOpen}>Zutaten zeigen</button>
    </div>
  );
}

/* ---------- Nachkauf-Erinnerung ---------- */

export function DueCard({ household, items, onAdd }: { household: Household; items: ItemDoc[]; onAdd: (name: string, qty: number, unit: ItemDoc['unit']) => void }) {
  const on = useFeature('nachkauf');
  const [gone, setGone] = useState<string[]>([]);
  if (!on) return null;
  const due = dueItems(household, items).filter((d) => !gone.includes(d.key));
  if (!due.length) return null;
  return (
    <div class="extra-card soft" data-testid="due">
      <h3>🔁 Wieder fällig?</h3>
      <div class="chips">
        {due.map((d) => (
          <button key={d.key} class="chip" onClick={() => { onAdd(d.name, d.entry.qty || 1, d.entry.unit || 'Stk'); setGone([...gone, d.key]); }} aria-label={`${d.name} auf die Liste (sonst alle ${Math.round(d.gap)} Tage)`}>
            + {d.name} <span class="muted small">alle {Math.round(d.gap)} T.</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- Budget und Monatsübersicht ---------- */

export function BudgetCard({ backend, household }: { backend: Backend; household: Household }) {
  const on = useFeature('budget');
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(household.budget ? String(household.budget) : '');
  if (!on) return null;
  const m = monthKey();
  // Abgehakte Artikel ohne bekannten Preis zählen nur mit (n), ohne Betrag: fehlende Felder sind 0
  const full = (x?: { total?: number; saved?: number; n?: number }) => ({ total: x?.total ?? 0, saved: x?.saved ?? 0, n: x?.n ?? 0 });
  const cur = full(household.spend?.[m]);
  const prevKey = monthKey(new Date(new Date().getFullYear(), new Date().getMonth(), 0).getTime() + 43200000);
  const prev = household.spend?.[prevKey] ? full(household.spend[prevKey]) : undefined;
  const monthName = new Date().toLocaleDateString('de-DE', { month: 'long' });
  const budget = household.budget ?? 0;
  const pct = budget ? Math.min(100, (cur.total / budget) * 100) : 0;
  const save = () => {
    const b = parseFloat(val.replace(',', '.'));
    backend.updateHousehold(household.id, { budget: b > 0 ? round2(b) : null });
    setEdit(false);
  };
  return (
    <section class="extra-card" data-testid="budget">
      <div class="row between"><h3>Euer {monthName}</h3>{!edit && <button class="link" onClick={() => setEdit(true)}>{budget ? 'Budget ändern' : 'Budget festlegen'}</button>}</div>
      {cur.n > 0 ? (
        <p>ca. <strong>{euro(cur.total)}</strong> eingekauft{cur.saved > 0 && <> · <span class="save">{euro(cur.saved)} gespart</span></>} <span class="muted small">({cur.n} Artikel abgehakt)</span></p>
      ) : (
        <p class="muted small">Sobald ihr Artikel abhakt, steht hier, was ihr diesen Monat ungefähr ausgegeben habt.</p>
      )}
      {budget > 0 && (
        <>
          <div class={`budget-bar ${cur.total > budget ? 'over' : ''}`} role="img" aria-label={`${Math.round(pct)} % vom Budget`}><span style={{ width: `${pct}%` }} /></div>
          <p class="small muted">{cur.total > budget ? `${euro(cur.total - budget)} über dem Budget von ${euro(budget)}` : `noch ${euro(budget - cur.total)} von ${euro(budget)}`}</p>
        </>
      )}
      {edit && (
        <form class="row" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input inputMode="decimal" value={val} onInput={(e) => setVal(e.currentTarget.value)} placeholder="z. B. 400" aria-label="Monatsbudget in Euro" />
          <span>€</span>
          <button class="btn small primary">OK</button>
        </form>
      )}
      {prev && prev.n > 0 && <p class="small muted">Letzter Monat: ca. {euro(prev.total)}{prev.saved > 0 ? `, ${euro(prev.saved)} gespart` : ''}</p>}
      <p class="small muted">Geschätzt aus Angebots- und euren eingetragenen Preisen. Artikel, deren Preis unbekannt ist, zählen nicht mit.</p>
    </section>
  );
}

/* ---------- Wer holt was / im Laden ---------- */

export function useMulti(household: Household) {
  const on = useFeature('werholt');
  return on && household.members.length > 1;
}

/** Tippen wechselt: niemand → erstes Mitglied → zweites … → niemand */
export function WhoChip({ it, household, backend }: { it: ItemDoc; household: Household; backend: Backend }) {
  if (!useMulti(household)) return null;
  const members = household.members;
  const idx = it.who ? members.indexOf(it.who) : -1;
  const next = idx + 1 < members.length ? members[idx + 1] : null;
  const name = it.who ? household.memberNames[it.who] ?? '?' : '';
  return (
    <button class={`who-chip ${it.who ? 'set' : ''}`} data-testid="who" aria-label={it.who ? `${it.name}: holt ${name}. Tippen zum Ändern` : `${it.name}: wer holt es?`} onClick={(e) => { e.stopPropagation(); backend.updateItem(household.id, it.id, { who: next }); }}>
      {it.who ? `👤 ${name}` : '👤 Wer?'}
    </button>
  );
}

const IN_STORE_MS = 3 * 3600_000;
export function InStoreBanner({ household, user }: { household: Household; user: User }) {
  if (!useMulti(household)) return null;
  const s = household.inStore;
  if (!s || s.uid === user.uid || Date.now() - s.at > IN_STORE_MS) return null;
  return <div class="instore" role="status" data-testid="instore">🛒 {s.name} ist gerade einkaufen{s.store ? ` (${s.store})` : ''}. Was ihr jetzt dazuschreibt, sieht {s.name} sofort.</div>;
}

/** Im Einkaufsmodus: den anderen zeigen, dass man im Laden ist (und beim Beenden wieder weg). */
export function useInStore(backend: Backend, household: Household, user: User | undefined, store: string | null) {
  const multi = useMulti(household);
  useEffect(() => {
    if (!multi || !user) return;
    backend.updateHousehold(household.id, { inStore: { uid: user.uid, name: household.memberNames[user.uid] ?? user.name, store: store ?? undefined, at: Date.now() } });
  }, [multi, user?.uid, store]);
  useEffect(() => () => { if (multi && user) backend.updateHousehold(household.id, { inStore: null }); }, [multi, user?.uid]);
}

/* ---------- Lohnt sich der Umweg? ---------- */

const EUR_PER_KM = 0.3;
export function DetourNote({ household, savings }: { household: Household; savings: SavingsResult | null }) {
  const on = useFeature('umweg');
  const [km, setKm] = useState<number | null>(null);
  const stores = household.selectedStores;
  const placeOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of savings?.analyses ?? []) for (const o of a.offers) m.set(o.store, o.place);
    return m;
  }, [savings]);
  const home = household.places.find((p) => p.active) ?? household.places[0];
  const far = stores.filter((s) => placeOf.get(s) && placeOf.get(s) !== home?.name);
  const near = stores.filter((s) => placeOf.get(s) === home?.name);
  const farPlace = far.length ? placeOf.get(far[0])! : '';
  useEffect(() => {
    if (!on || !home || !far.length) return;
    loadStoresFile(home.plz).then((f) => {
      const ks = (f?.stores ?? []).filter((s) => s.city === farPlace && s.km != null).map((s) => s.km!).sort((a, b) => a - b);
      setKm(ks.length ? ks[Math.floor(ks.length / 2)] : null);
    });
  }, [on, home?.plz, farPlace]);
  if (!on || !savings || !home || !far.length || !near.length) return null;
  const withAll = evaluatePlan(stores, savings.analyses);
  const onlyNear = evaluatePlan(near, savings.analyses);
  // Nur Artikel vergleichen, die es auch im eigenen Ort gibt
  let diff = 0; let onlyThere = 0;
  for (const a of savings.analyses) {
    const s = withAll.assignment.get(a.item.id);
    if (!s || !far.includes(s)) continue;
    const there = a.bestByStore.get(s)!.cost;
    const here = near.map((n) => a.bestByStore.get(n)?.cost).filter((x): x is number => x != null).sort((x, y) => x - y)[0];
    if (here == null) onlyThere++; else diff += here - there;
  }
  diff = round2(diff);
  const trip = km != null ? round2(km * 2 * EUR_PER_KM) : null;
  const worth = trip != null && diff > trip;
  return (
    <div class={`extra-card ${trip == null ? '' : worth ? 'soft' : 'warn'}`} data-testid="detour">
      <h3>🚗 Lohnt sich der Weg nach {farPlace}?</h3>
      <p class="small">
        Nur in {home.name}: ca. {euro(onlyNear.total)} für {[...onlyNear.assignment.values()].filter(Boolean).length} Artikel.
        Mit {far.join(' + ')}: ca. {euro(withAll.total)} für {[...withAll.assignment.values()].filter(Boolean).length} Artikel.
      </p>
      <p class="small">
        Dort günstiger: <strong>{euro(Math.max(0, diff))}</strong>{onlyThere ? `, ${onlyThere} Artikel gibt es nur dort im Angebot` : ''}.
        {trip != null && <> Fahrt hin und zurück ca. {Math.round(km! * 2)} km ≈ <strong>{euro(trip)}</strong> (0,30 €/km).</>}
      </p>
      {trip != null && <p><strong>{worth ? '👍 Lohnt sich.' : onlyThere ? '🤔 Nur wegen der Artikel, die es nur dort gibt.' : '👎 Lohnt sich eher nicht, außer ihr seid ohnehin dort.'}</strong></p>}
    </div>
  );
}

/* ---------- Kundenkarten ---------- */

export function CardsSection({ toast }: { toast: (m: string) => void }) {
  const on = useFeature('karten');
  const [cards, setCards] = useState<LoyaltyCard[]>(loadCards);
  const [show, setShow] = useState<LoyaltyCard | null>(null);
  const [adding, setAdding] = useState(false);
  if (!on) return null;
  const update = (c: LoyaltyCard[]) => { setCards(c); saveCards(c); };
  return (
    <section class="card stack" data-testid="cards">
      <h2>Kundenkarten</h2>
      {cards.length > 0 ? (
        <div class="cards-grid">
          {cards.map((c) => <button key={c.id} class="card-tile" onClick={() => setShow(c)}>{c.name}</button>)}
        </div>
      ) : <p class="muted small">Payback, DeutschlandCard & Co. hier ablegen und an der Kasse vorzeigen. Bleiben nur auf diesem Handy.</p>}
      <button class="btn" onClick={() => setAdding(true)}>+ Karte hinzufügen</button>
      {adding && <AddCard onClose={() => setAdding(false)} onSave={(c) => { update([...cards, c]); setAdding(false); toast(`${c.name} gespeichert`); }} />}
      {show && <ShowCard card={show} onClose={() => setShow(null)} onDelete={() => { update(cards.filter((x) => x.id !== show.id)); setShow(null); toast('Karte gelöscht'); }} />}
    </section>
  );
}

/** Für den Einkaufsmodus: Karten-Knopf, nur wenn es Karten gibt. */
export function CardsButton() {
  const on = useFeature('karten');
  const [cards] = useState(loadCards);
  const [show, setShow] = useState<LoyaltyCard | null>(null);
  const [pick, setPick] = useState(false);
  if (!on || !cards.length) return null;
  return (
    <>
      <button class="btn small" onClick={() => (cards.length === 1 ? setShow(cards[0]) : setPick(true))}>💳 Karte</button>
      {pick && (
        <div class="sheet-backdrop top" onClick={(e) => { if (e.target === e.currentTarget) setPick(false); }}>
          <div class="sheet" role="dialog" aria-modal="true" aria-label="Kundenkarte wählen">
            <div class="cards-grid">{cards.map((c) => <button key={c.id} class="card-tile" onClick={() => { setPick(false); setShow(c); }}>{c.name}</button>)}</div>
          </div>
        </div>
      )}
      {show && <ShowCard card={show} onClose={() => setShow(null)} />}
    </>
  );
}

function ShowCard({ card, onClose, onDelete }: { card: LoyaltyCard; onClose: () => void; onDelete?: () => void }) {
  return (
    <div class="sheet-backdrop top" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={`Karte ${card.name}`}>
        <div class="row between">
          <h2 class="sheet-title">{card.name}</h2>
          <button class="iconbtn ghost" aria-label="Schließen" onClick={onClose}><IconClose /></button>
        </div>
        <div class="card-show">
          <div dangerouslySetInnerHTML={{ __html: card.svg }} style={{ width: '100%' }} />
          <span class="code-num">{card.code}</span>
        </div>
        <p class="muted small">Bildschirm ganz hell stellen, dann liest die Kasse den Code am besten.</p>
        {onDelete && <button class="link danger-link" onClick={onDelete}>Karte löschen</button>}
      </div>
    </div>
  );
}

function AddCard({ onClose, onSave }: { onClose: () => void; onSave: (c: LoyaltyCard) => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [format, setFormat] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const photo = async (f?: File) => {
    if (!f) return;
    setBusy(true); setErr('');
    try {
      const r = await readCard(f);
      if (r) { setCode(r.code); setFormat(r.format); } else setErr('Kein Strichcode erkannt. Nummer bitte abtippen.');
    } catch { setErr('Das Foto ließ sich nicht lesen. Nummer bitte abtippen.'); }
    setBusy(false);
  };
  const save = async () => {
    const c = code.trim();
    if (!name.trim() || !c) { setErr('Bitte Namen und Nummer angeben.'); return; }
    setBusy(true);
    try {
      const fmt = format || guessFormat(c.replace(/\s+/g, ''));
      const svg = await drawCode(format ? c : c.replace(/\s+/g, ''), fmt);
      onSave({ id: String(Date.now()), name: name.trim(), code: c, format: fmt, svg, at: Date.now() });
    } catch { setErr('Aus dieser Nummer ließ sich kein Strichcode machen.'); setBusy(false); }
  };
  return (
    <div class="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="sheet tall" role="dialog" aria-modal="true" aria-label="Kundenkarte hinzufügen">
        <div class="row between">
          <h2 class="sheet-title">Kundenkarte hinzufügen</h2>
          <button class="iconbtn ghost" aria-label="Schließen" onClick={onClose}><IconClose /></button>
        </div>
        <div class="chips">{CARD_NAMES.map((n) => <button key={n} class={`chip ${name === n ? 'on' : ''}`} onClick={() => setName(n)}>{n}</button>)}</div>
        <label>Name<input value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="z. B. Payback" aria-label="Name der Karte" /></label>
        <label class="btn">📷 Strichcode der Karte fotografieren
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => photo(e.currentTarget.files?.[0])} />
        </label>
        <label>Kartennummer<input value={code} inputMode="text" onInput={(e) => { setCode(e.currentTarget.value); setFormat(''); }} placeholder="steht unter dem Strichcode" aria-label="Kartennummer" /></label>
        {err && <p class="error" role="alert">{err}</p>}
        <button class="btn primary big" disabled={busy} onClick={save}>{busy ? 'Einen Moment …' : 'Speichern'}</button>
      </div>
    </div>
  );
}

/* ---------- Ausgaben je Warengruppe aus Kassenbons ---------- */

export function BonMonthCard({ backend, household, toast, uid = '', scanOpen = false }: { backend: Backend; household: Household; toast: (m: string, undo?: () => void) => void; uid?: string; scanOpen?: boolean }) {
  const fMonth = useFeature('bonmonat');
  const fBon = useFeature('bon');
  const on = fMonth && fBon;
  const [ago, setAgo] = useState(0); // 0 = dieser Monat, 1 = letzter Monat
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [scan, setScan] = useState(scanOpen);
  const [showBon, setShowBon] = useState<string | null>(null);
  if (!on) return null;
  const now = new Date();
  const mDate = new Date(now.getFullYear(), now.getMonth() - ago, 15);
  const m = localMonth(mDate.getTime());
  const bons = household.bons?.[m] ?? {};
  const sum = monthSummary(bons);
  const monthName = mDate.toLocaleDateString('de-DE', { month: 'long' });
  const hasPrev = Object.keys(household.bons?.[localMonth(new Date(now.getFullYear(), now.getMonth() - 1, 15).getTime())] ?? {}).length > 0;
  const max = sum.byCat[0]?.sum ?? 0;

  const recat = (id: string, i: number, c: string) => {
    const b = bons[id];
    if (!b) return;
    const lines = b.lines.map((l, k) => (k === i ? { ...l, c } : l));
    backend.bump(household.id, { [`bons.${m}.${id}.lines`]: lines, [`bonCats.${historyKey(b.lines[i].n)}`]: c });
  };
  const removeBon = (id: string) => {
    const b = bons[id];
    backend.bump(household.id, { [`bons.${m}.${id}`]: null });
    toast(`Bon von ${b.store} entfernt`, () => backend.bump(household.id, { [`bons.${m}.${id}`]: b }));
  };

  return (
    <section class="extra-card" data-testid="bon-month">
      <div class="row between">
        <h3>Ausgaben laut Kassenbons</h3>
        {(hasPrev || ago > 0) && (
          <div class="chips" role="group" aria-label="Monat">
            <button class={`chip ${ago === 0 ? 'on' : ''}`} onClick={() => setAgo(0)}>Dieser Monat</button>
            <button class={`chip ${ago === 1 ? 'on' : ''}`} onClick={() => setAgo(1)}>Letzter</button>
          </div>
        )}
      </div>
      {sum.n === 0 ? (
        <p class="muted small">Fotografiert eure Kassenbons. Dann steht hier, wie viel ihr im {monthName} insgesamt und z. B. für Fleisch oder Süßes ausgegeben habt.</p>
      ) : (
        <>
          <p class="bon-total"><strong>{euro(sum.total)}</strong> <span class="muted small">im {monthName} · {sum.n} {sum.n === 1 ? 'Bon' : 'Bons'}</span></p>
          <ul class="bon-cats">
            {sum.byCat.map((g) => {
              const cat = byId(g.c);
              return (
                <li key={g.c}>
                  <button class="bon-cat" onClick={() => setOpenCat(openCat === g.c ? null : g.c)} aria-expanded={openCat === g.c} data-testid="bon-cat">
                    <span class="bon-cat-name">{cat.emoji} {cat.name}</span>
                    <span class="bon-bar" aria-hidden="true"><span style={{ width: `${max ? (g.sum / max) * 100 : 0}%` }} /></span>
                    <span class="bon-sum">{euro(g.sum)}</span>
                  </button>
                  {openCat === g.c && (
                    <ul class="bon-lines">
                      {g.lines.map((l) => (
                        <li key={`${l.id}-${l.i}`}>
                          <span class="grow">{l.n}<span class="muted tiny"> · {l.store}, {new Date(l.at).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}</span></span>
                          <span class="bon-sum">{euro(l.p)}</span>
                          <select value={l.c} onChange={(e) => recat(l.id, l.i, e.currentTarget.value)} aria-label={`Warengruppe von ${l.n} ändern`}>
                            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
                          </select>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          <p class="muted tiny">Warengruppen sind aus den abgekürzten Bon-Namen geschätzt. Falsches antippen und berichtigen, die App merkt es sich.</p>
          <details class="bon-list" open={sum.n <= 3}>
            <summary class="small">{sum.n === 1 ? "Euren Bon" : `Eure ${sum.n} Bons`} im {monthName} ansehen</summary>
            <ul>
              {Object.entries(bons).sort((a, b) => b[1].at - a[1].at).map(([id, b]) => (
                <li key={id}>
                  <button class="bon-open" onClick={() => setShowBon(id)} data-testid="bon-open">
                    <span>{new Date(b.at).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })} · {b.store}</span>
                    <strong>{euro(b.total)} ›</strong>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {showBon && bons[showBon] && <BonSheet bon={bons[showBon]} id={showBon} onRecat={(i, c) => recat(showBon, i, c)} onRemove={() => { removeBon(showBon); setShowBon(null); }} onClose={() => setShowBon(null)} />}
      {ago === 0 && (scan ? <ReceiptCard backend={backend} household={household} toast={toast} uid={uid} /> : <button class="btn soft" onClick={() => setScan(true)} data-testid="bon-scan"><IconCamera size={18} /> Kassenbon fotografieren</button>)}
    </section>
  );
}

function BonSheet({ bon, id, onRecat, onRemove, onClose }: { bon: Bon; id: string; onRecat: (i: number, c: string) => void; onRemove: () => void; onClose: () => void }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [big, setBig] = useState(false);
  useEffect(() => {
    let u: string | null = null;
    loadBonPhoto(id).then((b) => { u = b ? URL.createObjectURL(b) : null; setUrl(u); });
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [id]);
  const day = new Date(bon.at).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={`Bon von ${bon.store}`} onClick={(e) => e.stopPropagation()}>
        <div class="row between"><h2>{bon.store}</h2><button class="iconbtn ghost" onClick={onClose} aria-label="Schließen"><IconClose /></button></div>
        <p class="muted small">{day} · {bon.lines.length} Artikel · <strong>{euro(bon.total)}</strong></p>
        {url && <button class={`bon-photo ${big ? 'big' : ''}`} onClick={() => setBig(!big)} aria-label={big ? 'Foto verkleinern' : 'Foto vergrößern'}><img src={url} alt="Foto vom Kassenbon" /></button>}
        {url === null && <p class="muted tiny">Das Foto gibt es nur auf dem Handy, mit dem der Bon fotografiert wurde.</p>}
        <ul class="bon-lines">
          {bon.lines.map((l, i) => (
            <li key={i}>
              <span class="grow">{l.n}</span>
              <span class="bon-sum">{euro(l.p)}</span>
              <select value={l.c} onChange={(e) => onRecat(i, e.currentTarget.value)} aria-label={`Warengruppe von ${l.n} ändern`}>
                {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
              </select>
            </li>
          ))}
        </ul>
        <button class="link danger-link" onClick={onRemove}>Bon entfernen</button>
      </div>
    </div>
  );
}

/* ---------- Reiter „Ausgaben“: Kassenbons, Monatssumme, je Warengruppe ---------- */

export function ExpensesTab({ backend, household, toast, uid }: { backend: Backend; household: Household; toast: (m: string, undo?: () => void) => void; uid: string }) {
  return (
    <div class="tab">
      <header class="topbar"><h1>Ausgaben</h1><span class="muted small">Was ihr gekauft und bezahlt habt</span></header>
      <BonMonthCard backend={backend} household={household} toast={toast} uid={uid} scanOpen />
      <BudgetCard backend={backend} household={household} />
    </div>
  );
}
