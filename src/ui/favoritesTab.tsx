// Favoriten: Lieblingsprodukte per Strichcode-Foto oder Name anlegen und sehen, wo es sie gerade im Angebot gibt.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Backend, FavoriteDoc, Household, ItemDoc, User } from '../lib/backend';
import { emojiFor } from '../lib/categories';
import { brandCore, generalTerm, lookupProduct, offersForFavorite, readBarcode, thumbnail, type ProductInfo } from '../lib/products';
import type { StoreOffer } from '../lib/savings';
import { euro, normalize } from '../lib/savings';
import { dayLabel } from '../lib/upcoming';
import { IconCamera, IconCheck, IconPlus, IconTrash, IconClose } from './icons';
import { useFeature } from './bausteine';
import { aiRecognizeProduct } from '../lib/ai';

type Toast = (msg: string, undo?: () => void) => void;

interface Draft { info: ProductInfo | null; code?: string; photo?: string; msg: string }

export function FavoritesTab({ backend, user, household, items, offers, upcoming = [], toast }: {
  backend: Backend; user: User; household: Household; items: ItemDoc[]; offers: StoreOffer[]; upcoming?: StoreOffer[]; toast: Toast;
}) {
  const [favs, setFavs] = useState<FavoriteDoc[]>([]);
  const [busy, setBusy] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [name, setName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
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
        setDraft({ info: null, photo, msg: 'Kein Strichcode zu sehen. Wie heißt das Produkt?' });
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
    toast(`${clean} gespeichert`);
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

  return (
    <div class="tab favs">
      <header class="topbar">
        <h1>Favoriten</h1>
        <p class="muted">Eure Lieblingsprodukte und wo es sie gerade günstig gibt</p>
      </header>

      <div class="card fav-add">
        <button class="btn primary big-btn" onClick={() => fileRef.current?.click()} disabled={!!busy}>
          <IconCamera /> {busy || 'Produkt fotografieren'}
        </button>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} aria-label="Foto vom Produkt" data-testid="fav-photo" />
        <p class="muted small center">Am besten mit dem Strichcode im Bild</p>
        <form class="addbar" onSubmit={(e) => { e.preventDefault(); save(name, null); }}>
          <input value={draft ? '' : name} onInput={(e) => !draft && setName(e.currentTarget.value)} placeholder="Oder Namen eintippen" aria-label="Favorit eintippen" disabled={!!draft} />
          <button class="iconbtn accent" aria-label="Favorit speichern" disabled={!!draft || !name.trim()}><IconPlus /></button>
        </form>
      </div>

      {draft && (
        <div class="card fav-draft" role="dialog" aria-label="Neuer Favorit">
          <div class="row between">
            <strong>{draft.info ? 'Erkannt' : 'Fast geschafft'}</strong>
            <button class="iconbtn ghost" aria-label="Abbrechen" onClick={() => { setDraft(null); setName(''); }}><IconClose /></button>
          </div>
          <div class="fav-row">
            <FavImage src={draft.info?.image ?? draft.photo} name={name} />
            <div class="fav-main">
              {draft.msg && <p class="small muted">{draft.msg}</p>}
              <input value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="Name des Produkts" aria-label="Name des Produkts" autoFocus={!draft.info} />
              {draft.info?.brand && <span class="small muted">{draft.info.brand}{draft.info.quantity ? ` · ${draft.info.quantity}` : ''}</span>}
            </div>
          </div>
          <button class="btn primary" onClick={() => save(name, draft)} disabled={!name.trim()}>Als Favorit speichern</button>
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
          {favs.map((f) => ({ f, found: offersForFavorite(f, offers), soon: offersForFavorite(f, upcoming) }))
            // Zuerst, was jetzt im Angebot ist, dann was bald kommt, dann der Rest
            .sort((a, b) => (Number(!!b.found[0]) - Number(!!a.found[0])) || (Number(!!b.soon[0]) - Number(!!a.soon[0])))
            .map(({ f, found, soon }) => {
            const best = found[0] ?? null;
            const term = generalTerm(f.name, f.brand);
            // Markenname zum Anzeigen: "Coca-Cola" statt "Coca-Cola Company"
            const brandShown = f.brand ? f.brand.split(',')[0].replace(/\b(Company|GmbH|AG|Co\.?|KG|Deutschland|Germany|International)\b/gi, '').replace(/[\s&]+$/, '').trim() : '';
            const setOnly = (v: boolean) => backend.updateFavorite(household.id, f.id, { onlyBrand: v });
            const onListNow = onListNames.has(normalize(term));
            return (
              <li class={`card fav ${best ? 'has-deal' : soon[0] ? 'has-soon' : ''}`} key={f.id} data-testid="favorite">
                <div class="fav-row">
                  <FavImage src={f.image} name={f.name} />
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
                    <span class={`badge ${best.offer.coupon ? 'coupon' : ''}`} title="Mit „Auf die Liste“ wird genau dieses Angebot übernommen">
                      {best.exact ? 'Im Angebot' : 'Ähnlich im Angebot'}: {best.offer.store} · {euro(best.offer.price)}{best.offer.coupon ? ` · ${best.offer.couponHint ?? 'mit App/Karte'}` : ''}
                    </span>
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
                {soon[0] && (
                  <p class="soon-badge small" data-testid="fav-soon">⏳ Bald im Angebot: ab {dayLabel(soon[0].offer.from ?? '')} bei {soon[0].offer.store} · <strong>{euro(soon[0].offer.price)}</strong></p>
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
    </div>
  );
}

function FavImage({ src, name }: { src?: string; name: string }) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return <span class="fav-img emoji" aria-hidden="true">{emojiFor(name || '?')}</span>;
  return <img class="fav-img" src={src} alt="" onError={() => setBad(true)} />;
}
