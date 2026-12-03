// Baustein „Kassenbon einlesen“ (Versuch): Bon fotografieren, erkannte Artikel prüfen, Preise als eure Normalpreise übernehmen.
import { useRef, useState } from 'preact/hooks';
import type { Backend, FavoriteDoc, Household } from '../lib/backend';
import { useEffect } from 'preact/hooks';
import { APP_ROOT } from '../lib/offers';
import { parseReceipt, prettyName, readReceiptText, type Receipt } from '../lib/receipt';
import { euro, normalize, priceKey, round2 } from '../lib/savings';
import { IconCamera } from './icons';
import { useFeature } from './bausteine';
import { aiReadReceipt } from '../lib/ai';
import { historyKey } from '../lib/backend';
import { CATEGORIES, byId } from '../lib/categories';
import { bonCategory, expandBon, localMonth, saveBonPhoto } from '../lib/bons';
import { generalTerm } from '../lib/products';

interface Row { on: boolean; name: string; price: number; qty: number; cat: string; catSet?: boolean }

/** Keine Produkte: Pfand, Tüten, Rabatte, Zwischensummen */
const NOT_PRODUCT = /pfand|leergut|tuete|tasche|rabatt|coupon|summe|zwischen|gutschein|bonus|payback|mwst|steuer|rueckgeld|bar\b|ec\b|karte/;

export function ReceiptCard({ backend, household, toast, uid = '' }: { backend: Backend; household: Household; toast: (m: string) => void; uid?: string }) {
  const featMonth = useFeature('bonmonat');
  const featFavs = useFeature('bonfavoriten') && useFeature('favoriten');
  const [favs, setFavs] = useState<FavoriteDoc[]>([]);
  useEffect(() => (featFavs ? backend.watchFavorites(household.id, setFavs) : undefined), [backend, household.id, featFavs]);
  const [busy, setBusy] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [rec, setRec] = useState<Receipt | null>(null);
  const [rawText, setRawText] = useState('');
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [chain, setChain] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const featAi = useFeature('gemini');
  const useAi = featAi && !!backend.askGemini;
  const [how, setHow] = useState('');

  const onPhoto = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setBusy('Bon wird gelesen …');
    try {
      let r: Receipt | null = null;
      let text = '';
      if (useAi) {
        setBusy('KI liest den Bon …');
        try { r = await aiReadReceipt(backend, file); setHow('Gelesen von Gemini'); } catch { toast('KI gerade nicht erreichbar, Texterkennung auf dem Handy wird genutzt'); }
      }
      if (!r) {
        text = await readReceiptText(file, APP_ROOT, (p) => setBusy(`Bon wird gelesen … ${Math.round(p * 100)} %`));
        r = parseReceipt(text);
        setHow('Gelesen auf dem Handy');
      }
      setRawText(text);
      setPhoto(file);
      setRec(r);
      setChain(r.chain ?? '');
      setRows(r.lines.map((l) => { const name = prettyName(l.text); return { on: true, name, price: l.price, qty: l.qty, cat: bonCategory(name, household.bonCats) }; }));
    } catch {
      toast('Der Bon konnte nicht gelesen werden. Bitte noch einmal mit mehr Licht versuchen.');
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    if (!rows) return;
    const chosen = rows.filter((r) => r.on && r.name.trim() && r.price > 0);
    for (const r of chosen) {
      const unitPrice = round2(r.price / Math.max(1, r.qty));
      await backend.setPrice(household.id, priceKey(r.name), { name: r.name.trim(), price: unitPrice, unit: 'Stk' });
    }
    // Was auf dem Bon steht, kauft ihr wirklich: als Favorit merken (mit bezahltem Preis), Bekanntes nur aktualisieren
    let added = 0;
    if (featFavs) {
      const at = Date.now();
      for (const r of chosen) {
        const n = r.name.trim();
        if (n.length < 3 || NOT_PRODUCT.test(normalize(n))) continue;
        const paid = { price: round2(r.price / Math.max(1, r.qty)), store: chain.trim() || undefined, at };
        const same = favs.find((f) => normalize(f.name) === normalize(n));
        if (same) await backend.updateFavorite(household.id, same.id, { paid, bought: (same.bought ?? 1) + 1 });
        else { await backend.addFavorite(household.id, { name: n, paid, bought: 1, source: 'bon', addedBy: uid, createdAt: at }); added++; }
      }
    }
    // Monatsübersicht und „wo gibt es was“: der ganze Bon wird im Haushalt gemerkt
    if (featMonth && chosen.length) {
      const at = Date.now();
      const store = chain.trim() || 'Unbekanntes Geschäft';
      const id = `b${at.toString(36)}`;
      const lines = chosen.map((r) => ({ n: r.name.trim().slice(0, 60), p: round2(r.price), c: r.cat }));
      const set: Record<string, unknown> = { [`bons.${localMonth(at)}.${id}`]: { at, store, total: round2(lines.reduce((s, l) => s + l.p, 0)), lines } };
      for (const r of chosen) {
        if (r.catSet) set[`bonCats.${historyKey(r.name.trim())}`] = r.cat;
        const n = r.name.trim();
        if (chain.trim() && n.length >= 3 && !NOT_PRODUCT.test(normalize(n))) set[`bonWhere.${historyKey(generalTerm(expandBon(n)))}`] = { store: chain.trim(), price: round2(r.price / Math.max(1, r.qty)), at };
      }
      await backend.bump(household.id, set);
      if (photo) await saveBonPhoto(id, photo);
    }
    toast(`${chosen.length} ${chosen.length === 1 ? 'Preis' : 'Preise'}${chain ? ` von ${chain}` : ''} übernommen${added ? `, ${added} neu bei den Favoriten` : ''}`);
    setRows(null);
    setRec(null);
  };

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs && rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const sum = rows ? round2(rows.filter((r) => r.on).reduce((s, r) => s + r.price, 0)) : 0;

  return (
    <section class="card stack" aria-label="Kassenbon einlesen">
      <h2>Kassenbon einlesen <span class="tag try">Versuch</span></h2>
      {featAi && !backend.askGemini && <p class="small remembered">KI-Erkennung ist eingeschaltet, geht aber erst, wenn Firebase eingerichtet ist. Bis dahin liest das Handy selbst.</p>}
      <p class="muted small">Fotografiert den Bon. Die Preise werden eure Normalpreise, damit die App genauer rechnet, wie viel ihr spart.{featFavs ? ' Die Produkte kommen in die Favoriten, so meldet die App, wenn genau die im Angebot sind.' : ''} Die Erkennung läuft auf dem Handy, nichts wird hochgeladen. Beim ersten Mal lädt sie ca. 11 MB.</p>
      {!rows && (
        <button class="btn primary big-btn" onClick={() => fileRef.current?.click()} disabled={!!busy}>
          <IconCamera /> {busy || 'Bon fotografieren'}
        </button>
      )}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={onPhoto} aria-label="Foto vom Kassenbon" data-testid="receipt-photo" />
      {rows && (
        <div class="stack" role="group" aria-label="Erkannte Artikel">
          {rows.length === 0 ? (
            <p class="small">Auf dem Foto wurden keine Artikel erkannt. Am besten den Bon flach hinlegen, gerade von oben und mit viel Licht fotografieren.</p>
          ) : (
            <>
              <label>Geschäft<input value={chain} onInput={(e) => setChain(e.currentTarget.value)} aria-label="Geschäft" placeholder="z. B. Lidl" /></label>
              <p class="small muted">{how}. Bitte prüfen: Namen, Preis{featMonth ? ' und Warengruppe' : ''} könnt ihr ändern, Falsches abwählen.</p>
              <ul class="receipt-rows">
                {rows.map((r, i) => (
                  <li key={i} class={r.on ? '' : 'off'}>
                    <input type="checkbox" checked={r.on} onChange={(e) => set(i, { on: e.currentTarget.checked })} aria-label={`${r.name} übernehmen`} />
                    <input class="rname" value={r.name} onInput={(e) => set(i, { name: e.currentTarget.value })} aria-label="Artikelname" />
                    <input class="rprice" inputMode="decimal" value={r.price.toFixed(2).replace('.', ',')} onChange={(e) => { const v = parseFloat(e.currentTarget.value.replace(',', '.')); if (v >= 0) set(i, { price: round2(v) }); }} aria-label={`Preis ${r.name}`} />
                    {featMonth && (
                      <select class="rcat" value={r.cat} onChange={(e) => set(i, { cat: e.currentTarget.value, catSet: true })} aria-label={`Warengruppe ${r.name}`} title={byId(r.cat).name}>
                        {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
                      </select>
                    )}
                  </li>
                ))}
              </ul>
              <p class="small muted">Erkannt: {euro(sum)}{rec?.total ? ` · laut Bon ${euro(rec.total)}` : ''}{rec?.total && Math.abs(rec.total - sum) > 0.05 ? ' (nicht alles erkannt)' : ''}</p>
            </>
          )}
          {rawText && <details><summary class="small">Erkannter Text</summary><pre class="rawtext">{rawText}</pre></details>}
          <div class="row">
            <button class="btn" onClick={() => { setRows(null); setRec(null); }}>Verwerfen</button>
            {rows.length > 0 && <button class="btn primary grow" onClick={save}>{featFavs ? 'Übernehmen' : 'Preise übernehmen'}</button>}
          </div>
        </div>
      )}
    </section>
  );
}
