import { useEffect, useState } from 'preact/hooks';
import type { Backend, Household, User } from '../lib/backend';
import { FriendlyError, checkOwnCode, cleanCode } from '../lib/backend';
import type { KnownPrice } from '../lib/savings';
import { euro, priceKey } from '../lib/savings';
import { IconTrash } from './icons';
import { forgetHousehold } from '../lib/known';
import { CardsSection } from './extras';
import { APP_ROOT } from '../lib/offers';
import { BausteineCard, useFeature } from './bausteine';
import { ReceiptCard } from './receiptCard';

const VERSIONS = [
  { path: '', name: 'Version 1', desc: 'Klassische Liste' },
  { path: 'v2/', name: 'Version 2', desc: 'Liste nach Warengruppen' },
  { path: 'v3/', name: 'Version 3', desc: 'Kacheln zum Antippen' },
];

interface Props {
  backend: Backend;
  user: User;
  household: Household;
  prices: KnownPrice[];
  toast: (m: string) => void;
}

export function MoreTab({ backend, user, household, prices, toast }: Props) {
  const featBon = useFeature('bon');
  const featBonMonth = useFeature('bonmonat'); // dann steht der Kassenbon im Reiter „Ausgaben“
  const [renewing, setRenewing] = useState(false);
  const [own, setOwn] = useState('');
  const [ownErr, setOwnErr] = useState('');
  const [plz, setPlz] = useState('');
  const [place, setPlace] = useState('');
  const [hhName, setHhName] = useState(household.name);
  const [confirmLeave, setConfirmLeave] = useState<'' | 'signout' | 'leave'>('');
  useEffect(() => setHhName(household.name), [household.name]);

  const code = household.code;
  const inviteLink = `${location.origin}${location.pathname}?beitreten=${code}`;
  const share = async () => {
    const text = `Komm in unsere Einkaufsliste „${household.name}“! Öffne den Link und tritt mit dem Code ${code} bei.`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Einkaufsliste', text, url: inviteLink }); } catch { /* abgebrochen */ }
    } else {
      await navigator.clipboard?.writeText(`${text}\n${inviteLink}`).catch(() => undefined);
      toast('Einladung kopiert');
    }
  };
  const renew = async (ownCode?: string) => {
    setOwnErr('');
    if (ownCode !== undefined) {
      const r = checkOwnCode(ownCode);
      if (!r.code) { setOwnErr(r.error!); return; }
      ownCode = r.code;
    }
    try {
      const c = await backend.renewCode(household.id, user.uid, code, ownCode);
      setRenewing(false); setOwn('');
      toast(ownCode ? `Euer Code ist jetzt ${c}. Der alte gilt nicht mehr.` : 'Neuer Code erstellt, der alte gilt nicht mehr.');
    } catch (e) {
      if (e instanceof FriendlyError) setOwnErr(e.message); else toast('Neuer Code konnte nicht erstellt werden.');
    }
  };

  const addPlace = async (e: Event) => {
    e.preventDefault();
    if (!/^\d{5}$/.test(plz.trim())) { toast('Bitte eine 5-stellige Postleitzahl eingeben.'); return; }
    if (household.places.some((p) => p.plz === plz.trim())) { toast('Diesen Ort gibt es schon.'); return; }
    const name = place.trim() || plz.trim();
    await backend.updateHousehold(household.id, { places: [...household.places, { plz: plz.trim(), name, active: true }] });
    setPlz(''); setPlace('');
    toast(`${name} hinzugefügt`);
  };

  const togglePlace = (p: string) =>
    backend.updateHousehold(household.id, { places: household.places.map((x) => (x.plz === p ? { ...x, active: !x.active } : x)) });
  const removePlace = (p: string) =>
    backend.updateHousehold(household.id, { places: household.places.filter((x) => x.plz !== p) });

  const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);

  return (
    <div class="tab">
      <header class="topbar"><h1>Einstellungen</h1></header>

      <section class="card stack">
        <h2>Haushalt</h2>
        <form class="row" onSubmit={(e) => { e.preventDefault(); if (hhName.trim()) { backend.updateHousehold(household.id, { name: hhName.trim() }); toast('Gespeichert'); } }}>
          <input value={hhName} onInput={(e) => setHhName(e.currentTarget.value)} aria-label="Name des Haushalts" />
          <button class="btn small">Speichern</button>
        </form>
        <p class="muted small">Mitglieder: {[...new Set(household.members.map((m) => household.memberNames[m] ?? 'Unbekannt'))].join(', ')}</p>
        <div class="invite">
          <p class="muted small">Haushaltscode zum Beitreten und Wiederherstellen</p>
          <p class="code" data-testid="household-code">{code}</p>
          <button class="btn primary" onClick={share}>Code teilen</button>
          {!renewing ? (
            <button class="link" onClick={() => setRenewing(true)}>Eigenen Code wählen</button>
          ) : (
            <form class="stack" onSubmit={(e) => { e.preventDefault(); renew(own); }}>
              <label>Eigener Code: ein Wort und mindestens 4 Ziffern
                <input class="code-input" value={own} autocapitalize="characters" autocomplete="off" spellcheck={false} maxLength={20} placeholder="z. B. SONNE4711" aria-label="Eigener Code" onInput={(e) => { setOwn(cleanCode(e.currentTarget.value)); setOwnErr(''); }} />
              </label>
              {ownErr && <p class="error" role="alert">{ownErr}</p>}
              <p class="small muted">Der alte Code funktioniert danach nicht mehr. Wer schon drin ist, bleibt drin.</p>
              <div class="row wrap"><button class="btn primary">Diesen Code nehmen</button><button type="button" class="btn" onClick={() => renew()}>Zufälligen Code</button><button type="button" class="btn" onClick={() => { setRenewing(false); setOwnErr(''); }}>Abbrechen</button></div>
            </form>
          )}
        </div>
      </section>

      {featBon && !featBonMonth && <ReceiptCard backend={backend} household={household} toast={toast} uid={user.uid} />}

      <CardsSection toast={toast} />

      <BausteineCard />

      <section class="card stack">
        <h2>Orte</h2>
        <p class="muted small">Angebote werden für alle aktiven Orte gesucht.</p>
        <ul class="places">
          {household.places.map((p) => (
            <li key={p.plz} class="row between">
              <label class="switch-row">
                <input type="checkbox" class="switch" checked={p.active} onChange={() => togglePlace(p.plz)} />
                <span>{p.name} <span class="muted small">{p.plz}</span></span>
              </label>
              <button class="iconbtn ghost" aria-label={`${p.name} entfernen`} onClick={() => removePlace(p.plz)}><IconTrash size={18} /></button>
            </li>
          ))}
        </ul>
        <form class="row wrap" onSubmit={addPlace}>
          <input class="plz" inputMode="numeric" maxLength={5} placeholder="PLZ" value={plz} onInput={(e) => setPlz(e.currentTarget.value.replace(/\D/g, ''))} aria-label="Postleitzahl" />
          <input placeholder="Ortsname" value={place} onInput={(e) => setPlace(e.currentTarget.value)} aria-label="Ortsname" />
          <button class="btn small">Hinzufügen</button>
        </form>
      </section>

      {prices.length > 0 && (
        <section class="card stack">
          <h2>Eigene Preise</h2>
          <ul class="places">
            {prices.map((p) => (
              <li key={p.name} class="row between">
                <span>{p.name} <span class="muted small">{euro(p.price)} pro {p.unit}</span></span>
                <button class="iconbtn ghost" aria-label={`Preis für ${p.name} löschen`} onClick={() => backend.setPrice(household.id, priceKey(p.name), null)}><IconTrash size={18} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!isStandalone && (
        <section class="card stack">
          <h2>Auf den Home-Bildschirm</h2>
          {ios ? (
            <p class="small">In Safari unten auf <strong>Teilen</strong> (Quadrat mit Pfeil) tippen, dann <strong>„Zum Home-Bildschirm“</strong>.</p>
          ) : (
            <p class="small">In Chrome oben rechts auf <strong>⋮</strong> tippen, dann <strong>„App installieren“</strong> oder <strong>„Zum Startbildschirm hinzufügen“</strong>.</p>
          )}
        </section>
      )}

      <section class="card stack" aria-label="Darstellung">
        <h2>Darstellung</h2>
        <div class="versions">
          {VERSIONS.map((v) => {
            const href = APP_ROOT + v.path;
            const current = import.meta.env.BASE_URL === href;
            return (
              <a key={v.path} class={`version ${current ? 'on' : ''}`} href={href} aria-current={current ? 'page' : undefined}>
                <strong>{v.name}</strong><span class="muted small">{v.desc}</span>
              </a>
            );
          })}
        </div>
      </section>

      <section class="card stack">
        <h2>Dieses Gerät</h2>
        <p class="muted small">Du bist hier als {user.name} im Haushalt „{household.name}“.</p>
        {!confirmLeave ? (
          <>
            <button class="btn" onClick={() => setConfirmLeave('signout')}>Auf diesem Gerät abmelden</button>
            <button class="btn danger-outline" onClick={() => setConfirmLeave('leave')}>Haushalt verlassen</button>
          </>
        ) : (
          <div class="stack">
            <p class="small">{confirmLeave === 'signout'
              ? <>Merk dir vorher den Code <strong>{code}</strong>. Damit kommst du jederzeit wieder hinein.</>
              : <>Du wirst aus dem Haushalt entfernt. Die Liste bleibt für die anderen erhalten.</>}</p>
            <div class="row">
              <button class="btn danger" onClick={async () => {
                if (confirmLeave === 'leave') { await backend.leaveHousehold(user, household.id); forgetHousehold(household.code); }
                else await backend.signOut();
              }}>{confirmLeave === 'signout' ? 'Abmelden' : 'Verlassen'}</button>
              <button class="btn" onClick={() => setConfirmLeave('')}>Abbrechen</button>
            </div>
          </div>
        )}
      </section>
      {backend.mode === 'local' && <p class="hint">Vorschau-Modus: Daten bleiben nur auf diesem Gerät.</p>}
    </div>
  );
}
