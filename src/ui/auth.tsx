import { useState } from 'preact/hooks';
import type { Backend, User } from '../lib/backend';
import { FriendlyError, checkOwnCode, cleanCode, savedName } from '../lib/backend';
import { Logo } from './icons';
import { forgetHousehold, knownHouseholds, markPreviewImported, previewList } from '../lib/known';

function msg(e: unknown): string {
  return e instanceof FriendlyError ? e.message : 'Das hat nicht geklappt. Bitte Internetverbindung prüfen und noch einmal versuchen.';
}

/** Start ohne E-Mail: Name eingeben, dann Haushalt anlegen oder mit Code beitreten. */
export function WelcomeScreen({ backend, user, initialCode }: { backend: Backend; user: User | null; initialCode: string }) {
  const [name, setName] = useState(user?.name && user.name !== 'Ich' ? user.name : savedName());
  const [code, setCode] = useState(initialCode);
  const known = knownHouseholds();
  const [mode, setMode] = useState<'join' | 'create'>(initialCode || known.length ? 'join' : 'create');
  // Liste aus der früheren Vorschau (nur auf diesem Handy) in den echten Haushalt übernehmen
  const preview = backend.mode === 'firebase' ? previewList() : null;
  const [takeOver, setTakeOver] = useState(true);
  const [hhName, setHhName] = useState('');
  const [ownCode, setOwnCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async (m: 'join' | 'create', c: string) => {
    setError('');
    if (!name.trim()) { setError('Bitte gib deinen Namen ein.'); return; }
    if (m === 'join' && c.trim().length < 6) { setError('Bitte gib den Code ein, den du bekommen hast.'); return; }
    let own: string | undefined;
    if (m === 'create' && ownCode) { const r = checkOwnCode(ownCode); if (!r.code) { setError(r.error!); return; } own = r.code; }
    setBusy(true);
    try {
      const u = await backend.start(name);
      const hid = m === 'join' ? await backend.joinHousehold(u, c) : await backend.createHousehold(u, hhName.trim() || `Haushalt ${u.name}`, own);
      if (preview && takeOver && hid) { await backend.addItems(hid, u.uid, preview.items); markPreviewImported(); }
    } catch (err) {
      if (m === 'join' && err instanceof FriendlyError && known.some((k) => k.code === c)) forgetHousehold(c);
      if (location.search.includes('debug')) console.log('DBG welcome-error', (err as { code?: string }).code, String(err));
      setError(msg(err));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: Event) => { e.preventDefault(); go(mode, code); };

  return (
    <div class="screen center">
      <form class="auth-card" onSubmit={submit}>
        <Logo />
        <h1>Einkauf</h1>
        <p class="muted">Eure gemeinsame Einkaufsliste mit Angeboten aus der Nähe. Ohne Anmeldung, ohne E-Mail.</p>
        <label>Dein Name<input name="name" autocomplete="given-name" value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="z. B. Uwe" /></label>
        {known.length > 0 && (
          <div class="known" aria-label="Eure Haushalte auf diesem Handy">
            {known.map((k) => (
              <button type="button" key={k.code} class="btn known-hh" disabled={busy} onClick={() => go('join', k.code)}>
                <span>Weiter mit <strong>{k.name}</strong></span><span class="muted small">Code {k.code}</span>
              </button>
            ))}
          </div>
        )}
        <div class="segmented" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'join'} class={mode === 'join' ? 'on' : ''} onClick={() => { setMode('join'); setError(''); }}>Ich habe schon einen Haushalt</button>
          <button type="button" role="tab" aria-selected={mode === 'create'} class={mode === 'create' ? 'on' : ''} onClick={() => { setMode('create'); setError(''); }}>Neuen anlegen</button>
        </div>
        {mode === 'join' ? (
          <label>Haushaltscode
            <input name="code" class="code-input" value={code} autocapitalize="characters" autocomplete="off" spellcheck={false} maxLength={20} placeholder="z. B. SONNE4711" onInput={(e) => setCode(cleanCode(e.currentTarget.value))} />
          </label>
        ) : (
          <>
            <label>Name des Haushalts (optional)<input name="household" value={hhName} onInput={(e) => setHhName(e.currentTarget.value)} placeholder={`Haushalt ${name || '…'}`} /></label>
            <label>Eigener Code zum Merken (optional)
              <input name="owncode" class="code-input" value={ownCode} autocapitalize="characters" autocomplete="off" spellcheck={false} maxLength={20} placeholder="Wort + 4 Ziffern, z. B. SONNE4711" onInput={(e) => setOwnCode(cleanCode(e.currentTarget.value))} />
            </label>
          </>
        )}
        {preview && (
          <label class="check">
            <input type="checkbox" checked={takeOver} onChange={(e) => setTakeOver(e.currentTarget.checked)} />
            <span>Bisherige Liste von diesem Handy übernehmen ({preview.items.length} Artikel)</span>
          </label>
        )}
        {error && <p class="error" role="alert">{error}</p>}
        <button class="btn primary big" disabled={busy}>
          {busy ? 'Einen Moment …' : mode === 'join' ? 'Beitreten' : 'Haushalt anlegen'}
        </button>
        <p class="muted small">{mode === 'join'
          ? 'Den Code findet ihr in der App unter „Mehr“ auf dem Handy, auf dem der Haushalt schon läuft. Mit dem Code kommst du auf jedem Handy und in jeder Version wieder hinein.'
          : 'Mit dem Code kommen andere in euren Haushalt und du selbst auf jedem Handy wieder hinein. Ohne eigenen Code bekommst du einen zufälligen.'}</p>
        {backend.mode === 'local' && <p class="hint">Vorschau-Modus: Daten bleiben nur auf diesem Gerät.</p>}
      </form>
    </div>
  );
}
