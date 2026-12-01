import { useState } from 'preact/hooks';
import type { Backend, User } from '../lib/backend';
import { FriendlyError, savedName } from '../lib/backend';
import { Logo } from './icons';

function msg(e: unknown): string {
  return e instanceof FriendlyError ? e.message : 'Das hat nicht geklappt. Bitte Internetverbindung prüfen und noch einmal versuchen.';
}

/** Start ohne E-Mail: Name eingeben, dann Haushalt anlegen oder mit Code beitreten. */
export function WelcomeScreen({ backend, user, initialCode }: { backend: Backend; user: User | null; initialCode: string }) {
  const [name, setName] = useState(user?.name && user.name !== 'Ich' ? user.name : savedName());
  const [code, setCode] = useState(initialCode);
  const [mode, setMode] = useState<'join' | 'create'>(initialCode ? 'join' : 'create');
  const [hhName, setHhName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: Event) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) { setError('Bitte gib deinen Namen ein.'); return; }
    if (mode === 'join' && code.trim().length < 6) { setError('Bitte gib den Code ein, den du bekommen hast.'); return; }
    setBusy(true);
    try {
      const u = await backend.start(name);
      if (mode === 'join') await backend.joinHousehold(u, code);
      else await backend.createHousehold(u, hhName.trim() || `Haushalt ${u.name}`);
    } catch (err) {
      if (location.search.includes('debug')) console.log('DBG welcome-error', (err as { code?: string }).code, String(err));
      setError(msg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="screen center">
      <form class="auth-card" onSubmit={submit}>
        <Logo />
        <h1>Einkauf</h1>
        <p class="muted">Eure gemeinsame Einkaufsliste mit Angeboten aus der Nähe. Ohne Anmeldung, ohne E-Mail.</p>
        <label>Dein Name<input name="name" autocomplete="given-name" value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="z. B. Uwe" /></label>
        <div class="segmented" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'create'} class={mode === 'create' ? 'on' : ''} onClick={() => { setMode('create'); setError(''); }}>Neuer Haushalt</button>
          <button type="button" role="tab" aria-selected={mode === 'join'} class={mode === 'join' ? 'on' : ''} onClick={() => { setMode('join'); setError(''); }}>Mit Code beitreten</button>
        </div>
        {mode === 'join' ? (
          <label>Haushaltscode
            <input name="code" class="code-input" value={code} autocapitalize="characters" autocomplete="off" spellcheck={false} maxLength={8} placeholder="z. B. K7M2Q9XA" onInput={(e) => setCode(e.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          </label>
        ) : (
          <label>Name des Haushalts (optional)<input name="household" value={hhName} onInput={(e) => setHhName(e.currentTarget.value)} placeholder={`Haushalt ${name || '…'}`} /></label>
        )}
        {error && <p class="error" role="alert">{error}</p>}
        <button class="btn primary big" disabled={busy}>
          {busy ? 'Einen Moment …' : mode === 'join' ? 'Beitreten' : 'Haushalt anlegen'}
        </button>
        <p class="muted small">{mode === 'join'
          ? 'Den Code findet jemand aus deinem Haushalt in der App unter „Mehr“. Mit demselben Code kommst du auch auf einem neuen Handy wieder hinein.'
          : 'Danach bekommst du einen Code, mit dem andere deinem Haushalt beitreten können.'}</p>
        {backend.mode === 'local' && <p class="hint">Vorschau-Modus: Daten bleiben nur auf diesem Gerät.</p>}
      </form>
    </div>
  );
}
