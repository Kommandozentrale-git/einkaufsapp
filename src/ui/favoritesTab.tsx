// Favoriten: Lieblingsprodukte per Strichcode-Foto oder Name anlegen und sehen, wo es sie gerade im Angebot gibt.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Backend, FavoriteDoc, Household, ItemDoc, User } from '../lib/backend';
import { emojiFor } from '../lib/categories';
import { brandCore, favoriteStatus, generalTerm, lookupProduct, readBarcode, thumbnail, type ProductInfo } from '../lib/products';
import type { StoreOffer } from '../lib/savings';
import { euro, normalize } from '../lib/savings';
import { dayLabel } from '../lib/upcoming';
import { IconCamera, IconCheck, IconPlus, IconTrash, IconClose } from './icons';
import { useFeature } from './bausteine';
import { aiRecognizeProduct } from '../lib/ai';
import { readPackageWords } from '../lib/receipt';
import { APP_ROOT } from '../lib/offers';

type Toast = (msg: string, undo?: () => void) => void;

interface Draft { info: ProductInfo | null; code?: string; photo?: string; msg: string; /** vom Foto gelesene Wörter als Namensvorschlag */ words?: string[]; reading?: boolean }

export function FavoritesTab({ backend, user, household, items, offers, upcoming = [], toast, preferStores = [] }: {
  backend: Backend; user: User; household: Household; items: ItemDoc[]; offers: StoreOffer[]; upcoming?: StoreOffer[]; toast: Toast;
  /** Gleicher Preis in mehreren Filialen: dieselbe nehmen wie Liste und Tour */ preferStores?: string[];
}) {
  const [favs, setFavs] = useState<FavoriteDoc[]>([]);
  const [busy, setBusy] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [name, setName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [cmp, setCmp] = useState<{ f: FavoriteDoc; o: StoreOffer; soon: boolean; exact: boolean } | null>(null);
  // Wohin kommt ein neues Produkt? Gemerkt pro Handy
  const [dest, setDestS] = useState<'fav' | 'list' | 'both'>(() => { try { return (localStorage.getItem('einkaufsapp-ziel') as 'fav') || 'fav'; } catch { return 'fav'; } });
  const setDest = (d: typeof dest) => { setDestS(d); try { localStorage.setItem('einkaufsapp-ziel', d); } catch { /* egal */ } };
  const featAi = useFeature('gemini');
  useEffect(() => backend.watchFavorites(household.id, setFavs), [backend, household.id]);

  const onPhoto = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setBusy('Strichcode wird gelesen …');
    try {
      const [code, photo] = await Promise.all([readBarcode(file).catch(() => null), thumbnail(file).catch(() => undefined)]);
      if (!code) {
        if (featAi && backend.askGemini) {
          setBusy('KI erkennt das Produkt …');
          const ai = await aiRecognizeProduct(backend, file).catch(() => null);
          if (ai) {
            setDraft({ info: { name: ai.name, brand: ai.brand, quantity: ai.quantity }, photo, msg: 'Von der KI erkannt, bitte kurz prüfen.' });
            setName(ai.name);
            return;
          }
        }
        // Zweites Foto ohne Code: das erste Bild behalten
        const keep = draft && !draft.info ? (draft.photo ?? photo) : photo;
        setDraft({ info: null, photo: keep, msg: 'Fotografiere noch den Strichcode (meist hinten oder unten auf der Packung) oder tippe den Namen ein.', reading: true });
        // Kostenlos im Handy: Schrift auf der Packung lesen und als Namensvorschlag anbieten
        readPackageWords(file, APP_ROOT)
          .then((words) => setDraft((d) => (d && !d.info ? { ...d, words, reading: false } : d)))
          .catch(() => setDraft((d) => (d && !d.info ? { ...d, reading: false } : d)));
        return;
      }
      const dup = favs.find((f) => f.code === code);
      if (dup) { toast(`${dup.name} ist schon in den Favoriten`); return; }
      setBusy('Produkt wird nachgeschlagen …');
      let info: ProductInfo | null = null;
      let msg = '';
      try { info = await lookupProduct(code); } catch { msg = 'Gerade keine Verbindung zur Produktdatenbank. Wie heißt das Produkt?'; }
      if (!info && !msg) msg = 'Dieses Produkt kennt die Datenbank noch nicht. Wie heißt es?';
      setDraft({ info, code, photo, msg });
      setName(info?.name ?? '');
    } finally {
      setBusy('');
    }
  };

  const save = async (n: string, d: Draft | null) => {
    const clean = n.trim();
    if (!clean) return;
    const toList = dest !== 'fav';
    const toFav = dest !== 'list';
    if (toList) {
      const term = generalTerm(clean, d?.info?.brand);
      if (!items.some((i) => !i.done && normalize(i.name) === normalize(term))) {
        const note = [d?.info?.brand?.split(',')[0], clean !== term ? clean : ''].filter(Boolean).join(' · ') || undefined;
        backend.addItems(household.id, user.uid, [{ name: term, qty: 1, unit: 'Stk', note }]);
      }
    }
    if (!toFav) { toast(`${clean} auf die Einkaufsliste gesetzt`); setDraft(null); setName(''); return; }
    if (!d && favs.some((f) => normalize(f.name) === normalize(clean))) { toast(`${clean} ist schon in den Favoriten`); return; }
    await backend.addFavorite(household.id, {
      name: clean,
      brand: d?.info?.brand,
      code: d?.code,
      quantity: d?.info?.quantity,
      image: d?.info?.image ?? d?.photo,
      stores: d?.info?.stores,
      addedBy: user.uid,
      createdAt: Date.now(),
    });
    toast(toList ? `${clean} gespeichert und auf die Liste gesetzt` : `${clean} gespeichert`);
    setDraft(null);
    setName('');
  };

  const onList = (f: FavoriteDoc, best: StoreOffer | null) => {
    const term = generalTerm(f.name, f.brand);
    const open = items.find((i) => !i.done && normalize(i.name) === normalize(term));
    if (open) { toast(`${term} steht schon auf der Liste`); return; }
    const note = [f.onlyBrand === false ? '' : f.brand, f.name.toLowerCase().includes(term.toLowerCase()) && f.name !== term ? f.name : ''].filter(Boolean).join(' · ') || undefined;
    backend.addItems(household.id, user.uid, [{
      name: term, qty: 1, unit: 'Stk', note,
      pick: best ? { offerId: best.id, title: best.title, store: best.store, price: best.price } : null,
    }]);
    toast(`${term} auf die Liste gesetzt`);
  };

  const remove = (f: FavoriteDoc) => {
    backend.deleteFavorite(household.id, f.id);
    const { id: _id, ...rest } = f;
    toast(`${f.name} entfernt`, () => { backend.addFavorite(household.id, rest); });
  };

  const onListNames = new Set(items.filter((i) => !i.done).map((i) => normalize(i.name)));
  const stats = favs.map((f) => ({ f, st: favoriteStatus(f, offers, upcoming, preferStores) }));
  const nNow = stats.filter((x) => x.st.best).length;
  const nSoon = stats.filter((x) => !x.st.best && x.st.soonAll[0]).length;

  return (
    <div class="tab favs">
      <header class="topbar">
        <h1>Favoriten</h1>
        <p class="muted">Eure Lieblingsprodukte und wo es sie gerade günstig gibt</p>
      </header>

      {favs.length > 0 && (
        <div class="fav-overview" data-testid="fav-overview">
          {nNow > 0 && <span class="ov now"><strong>{nNow}</strong> jetzt im Angebot</span>}
          {nSoon > 0 && <span class="ov soon"><strong>{nSoon}</strong> bald im Angebot</span>}
          <span class="ov none"><strong>{favs.length - nNow - nSoon}</strong> gerade nicht</span>
        </div>
      )}

      <div class="card fav-add">
        <button class="btn primary big-btn" onClick={() => fileRef.current?.click()} disabled={!!busy}>
          <IconCamera /> {busy || 'Produkt fotografieren'}
        </button>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} aria-label="Foto vom Produkt" data-testid="fav-photo" />
        <p class="muted small center">Am besten mit dem Strichcode im Bild</p>
        <div class="dest" role="group" aria-label="Neues Produkt kommt auf">
          <span class="small muted">Kommt auf:</span>
          {([['fav', '⭐ Favoriten'], ['list', '🛒 Einkaufsliste'], ['both', 'Beides']] as const).map(([k, l]) => (
            <button key={k} class={`chip small ${dest === k ? 'on' : ''}`} aria-pressed={dest === k} onClick={() => setDest(k)}>{l}</button>
          ))}
        </div>
        <form class="addbar" onSubmit={(e) => { e.preventDefault(); save(name, null); }}>
          <input value={draft ? '' : name} onInput={(e) => !draft && setName(e.currentTarget.value)} placeholder="Oder Namen eintippen" aria-label="Favorit eintippen" disabled={!!draft} />
          <button class="iconbtn accent" aria-label={dest === 'list' ? 'Auf die Einkaufsliste' : 'Favorit speichern'} disabled={!!draft || !name.trim()}><IconPlus /></button>
        </form>
      </div>

      {draft && (
        <div class="card fav-draft" role="dialog" aria-label="Neuer Favorit">
          <div class="row between">
            <strong>{draft.info ? 'Erkannt' : draft.code ? 'Produkt unbekannt' : 'Kein Strichcode gefunden'}</strong>
            <button class="iconbtn ghost" aria-label="Abbrechen" onClick={() => { setDraft(null); setName(''); }}><IconClose /></button>
          </div>
          <div class="fav-row">
            <FavImage src={draft.info?.image ?? draft.photo} name={name} />
            <div class="fav-main">
              {draft.msg && <p class="small muted">{draft.msg}</p>}
              <input ref={nameRef} value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="Name des Produkts" aria-label="Name des Produkts" autoFocus={!draft.info && !!draft.code} />
              {draft.info?.brand && <span class="small muted">{draft.info.brand}{draft.info.quantity ? ` · ${draft.info.quantity}` : ''}</span>}
            </div>
          </div>
          {!draft.info && !draft.code && (
            <>
              {draft.reading && <p class="small muted" data-testid="fav-reading">Schrift auf dem Foto wird gelesen …</p>}
              {!!draft.words?.length && (
                <div data-testid="fav-words">
                  <p class="small muted">Vom Foto gelesen, antippen zum Übernehmen:</p>
                  <div class="chips">
                    {draft.words.map((w) => (
                      <button key={w} class={`chip ${name.split(' ').includes(w) ? 'on' : ''}`} onClick={() => setName((n) => (n.split(' ').includes(w) ? n.split(' ').filter((x) => x !== w).join(' ') : (n.trim() + ' ' + w).trim()))}>{w}</button>
                    ))}
                  </div>
                </div>
              )}
              <button class="btn soft" onClick={() => fileRef.current?.click()} disabled={!!busy}><IconCamera size={18} /> Strichcode fotografieren</button>
            </>
          )}
          <button class={`btn primary ${name.trim() ? '' : 'wait'}`} onClick={() => { if (name.trim()) save(name, draft); else { nameRef.current?.focus(); toast('Bitte erst den Namen eintragen'); } }}>{dest === 'list' ? 'Auf die Einkaufsliste' : dest === 'both' ? 'Speichern und auf die Liste' : 'Als Favorit speichern'}</button>
        </div>
      )}

      {favs.length === 0 && !draft ? (
        <div class="empty">
          <p class="big-emoji" aria-hidden="true">⭐</p>
          <p><strong>Noch keine Favoriten.</strong></p>
          <p class="muted">Fotografiere den Strichcode von einem Produkt, das ihr oft kauft. Hier steht dann, wo es das gerade im Angebot gibt.</p>
        </div>
      ) : (
        <ul class="favlist">
          {stats.map(({ f, st }) => ({ f, found: st.found, soon: st.soon, st }))
            // Zuerst, was jetzt im Angebot ist, dann was bald kommt, dann der Rest
            .sort((a, b) => (Number(!!b.found[0]) - Number(!!a.found[0])) || (Number(!!b.soon[0]) - Number(!!a.soon[0])))
            .map(({ f, found, soon, st }) => {
            const best = found[0] ?? null;
            const term = generalTerm(f.name, f.brand);
            // Markenname zum Anzeigen: "Coca-Cola" statt "Coca-Cola Company"
            const brandShown = f.brand ? f.brand.split(',')[0].replace(/\b(Company|GmbH|AG|Co\.?|KG|Deutschland|Germany|International)\b/gi, '').replace(/[\s&]+$/, '').trim() : '';
            const setOnly = (v: boolean) => backend.updateFavorite(household.id, f.id, { onlyBrand: v });
            const onListNow = onListNames.has(normalize(term));
            return (
              <li class={`card fav ${best ? 'has-deal' : soon[0] ? 'has-soon' : ''}`} key={f.id} data-testid="favorite">
                <div class="fav-row">
                  <FavImage src={f.image} name={term} />
                  <div class="fav-main">
                    <strong class="fav-name">{f.name}</strong>
                    {(f.brand || f.quantity) && <span class="small muted">{[f.brand, f.quantity].filter(Boolean).join(' · ')}</span>}
                  </div>
                  <button class="iconbtn ghost" aria-label={`${f.name} entfernen`} onClick={() => remove(f)}><IconTrash size={18} /></button>
                </div>
                {brandShown && brandCore(f.brand) && (
                  f.onlyBrand === undefined ? (
                    <div class="brand-ask" data-testid="brand-ask">
                      <span class="small"><strong>Nur {brandShown}?</strong> Oder auch {term} anderer Marken?</span>
                      <div class="chips">
                        <button class="chip" onClick={() => setOnly(true)}>Nur {brandShown}</button>
                        <button class="chip" onClick={() => setOnly(false)}>Auch andere Marken</button>
                      </div>
                    </div>
                  ) : (
                    <button class="link small brand-mode" onClick={() => setOnly(!f.onlyBrand)} aria-label={f.onlyBrand ? `Nur ${brandShown}, ändern` : 'Auch andere Marken, ändern'}>
                      {f.onlyBrand ? `Nur ${brandShown}` : `${term}: alle Marken`} · ändern
                    </button>
                  )
                )}
                {best ? (
                  <div class="fav-offers" data-testid="fav-offer">
                    <button class={`badge tap ${best.offer.coupon ? 'coupon' : ''}`} data-testid="fav-offer-open" onClick={() => setCmp({ f, o: best.offer, soon: false, exact: best.exact })} aria-label={`Vergleichen: ${best.offer.title} bei ${best.offer.store}`}>
                      {best.exact ? 'Im Angebot' : 'Ähnlich im Angebot'}: {best.offer.store} · {euro(best.offer.price)}{best.offer.coupon ? ` · ${best.offer.couponHint ?? 'mit App/Karte'}` : ''}<span class="offer-title">{best.offer.title}{best.offer.packSize ? ` (${best.offer.packSize})` : ''} ›</span>
                    </button>
                    {found.length > 1 && (
                      <details>
                        <summary class="small">{found.length - 1} weitere {found.length === 2 ? 'Angebot' : 'Angebote'} zum Auswählen</summary>
                        <ul class="fav-more">
                          {found.slice(1, 8).map(({ offer: o }) => (
                            <li key={o.store + o.id}>
                              <button class="fav-pick small" onClick={() => onList(f, o)} disabled={onListNow} aria-label={`${o.title} bei ${o.store} auf die Liste`}>
                                <span>{o.store}: {o.title}{o.packSize ? ` (${o.packSize})` : ''}</span><strong>{euro(o.price)}</strong>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                ) : !soon[0] ? (
                  <p class="small muted">Gerade in keinem Prospekt an euren Orten.</p>
                ) : null}
                {!soon[0] && st.soonAll[0] && (
                  <p class="small muted" data-testid="fav-soon-same">⏳ Ab {dayLabel(st.soonAll[0].offer.from ?? '')} auch bei {st.soonAll[0].offer.store} im Angebot · {euro(st.soonAll[0].offer.price)} · {st.soonAll[0].offer.title}{best && st.soonAll[0].offer.price >= best.offer.price - 0.09 ? ' (nicht günstiger als jetzt)' : ''}</p>
                )}
                {soon[0] && (
                  <p class="soon-badge small tap" data-testid="fav-soon" role="button" tabIndex={0} onClick={() => setCmp({ f, o: soon[0].offer, soon: true, exact: soon[0].exact })}>⏳ Bald im Angebot: ab {dayLabel(soon[0].offer.from ?? '')} bei {soon[0].offer.store} · <strong>{euro(soon[0].offer.price)}</strong><span class="offer-title">{soon[0].offer.title}{soon[0].offer.packSize ? ` (${soon[0].offer.packSize})` : ''} ›</span></p>
                )}
                {f.paid && (
                  <p class="small muted" data-testid="fav-paid">
                    Zuletzt bezahlt: {euro(f.paid.price)}{f.paid.store ? ` bei ${f.paid.store}` : ''}{f.bought && f.bought > 1 ? ` · ${f.bought}× auf Bons` : ''}
                    {st.belowPaid ? <strong class="save"> · Angebot {st.belowPaid} % günstiger</strong> : null}
                    {st.stockUp ? <strong class="save"> · hält lange, Vorrat lohnt sich</strong> : null}
                  </p>
                )}
                {f.stores?.length ? <p class="small muted">Laut Produktdatenbank deutschlandweit z. B. bei: {f.stores.join(', ')}</p> : null}
                <button class={`btn ${onListNow ? 'ghost' : 'soft'}`} onClick={() => onList(f, best && best.exact ? best.offer : null)} disabled={onListNow}>
                  {onListNow ? <><IconCheck size={16} /> Steht auf der Liste</> : <><IconPlus size={16} /> Auf die Liste</>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {cmp && <CompareSheet f={cmp.f} o={cmp.o} soon={cmp.soon} same={cmp.exact} onClose={() => setCmp(null)} onTake={onListNames.has(normalize(generalTerm(cmp.f.name, cmp.f.brand))) ? undefined : () => { onList(cmp.f, cmp.soon ? null : cmp.o); setCmp(null); }} />}
    </div>
  );
}

function FavImage({ src, name }: { src?: string; name: string }) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return <span class="fav-img emoji" aria-hidden="true">{emojiFor(name || '?')}</span>;
  return <img class="fav-img" src={src} alt="" onError={() => setBad(true)} />;
}

/** Links euer Produkt (Foto/Strichcode), rechts das Angebot wie im Prospekt: selbst sehen, ob es dasselbe ist. */
function CompareSheet({ f, o, soon, same, onClose, onTake }: { f: FavoriteDoc; o: StoreOffer; soon: boolean; same: boolean; onClose: () => void; onTake?: () => void }) {
  const d = (x?: string) => (x ? new Date(x.slice(0, 10) + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }) : '');
  return (
    <div class="sheet-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="sheet compare" role="dialog" aria-modal="true" aria-label="Produkt vergleichen">
        <div class="row between">
          <h2 class="sheet-title">Ist das dasselbe?</h2>
          <button class="iconbtn ghost" aria-label="Schließen" onClick={onClose}><IconClose /></button>
        </div>
        <div class="compare-grid">
          <div class="compare-col">
            <p class="eyebrow">Euer Produkt</p>
            <FavImage src={f.image} name={f.name} />
            <strong>{f.name}</strong>
            <dl class="offer-facts">
              {f.brand && <><dt>Marke</dt><dd>{f.brand}</dd></>}
              {f.quantity && <><dt>Packung</dt><dd>{f.quantity}</dd></>}
              {f.code && <><dt>Strichcode</dt><dd>{f.code}</dd></>}
              {f.paid && <><dt>Zuletzt bezahlt</dt><dd>{euro(f.paid.price)}{f.paid.store ? ` bei ${f.paid.store}` : ''}</dd></>}
            </dl>
          </div>
          <div class="compare-col">
            <p class="eyebrow">{soon ? 'Bald im Prospekt' : 'Im Prospekt'}</p>
            <FavImage src={o.image} name={o.title} />
            <strong>{o.title}</strong>
            <dl class="offer-facts">
              {o.brand && <><dt>Marke</dt><dd>{o.brand}</dd></>}
              {o.packSize && <><dt>Packung</dt><dd>{o.packSize}</dd></>}
              <dt>Preis</dt><dd><strong>{euro(o.price)}</strong>{o.oldPrice ? <> <s class="muted">{euro(o.oldPrice)}</s></> : null}</dd>
              {o.refPrice && o.refUnit && <><dt>Grundpreis</dt><dd>{euro(o.refPrice)} je {o.refUnit}</dd></>}
              <dt>Geschäft</dt><dd>{o.store}</dd>
              {(o.from || o.to) && <><dt>Gültig</dt><dd>{o.from ? d(o.from) : ''}{o.to ? ` bis ${d(o.to)}` : ''}</dd></>}
            </dl>
          </div>
        </div>
        <p class={`small ${same ? 'save' : 'muted'}`}>{same ? 'Gleiche Marke wie euer Produkt. Packung und Sorte bitte selbst vergleichen.' : 'Andere Marke: ähnliches Produkt, nicht genau eures.'}</p>
        {onTake && <button class="btn primary big" onClick={onTake}>{soon ? 'Auf die Liste' : 'Mit diesem Angebot auf die Liste'}</button>}
      </div>
    </div>
  );
}
