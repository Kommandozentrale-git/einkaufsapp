// Diktieren über die Tastatur: funktioniert auf jedem iPhone und Android, auch als Homebildschirm-App.
// Zeigt, was gerade erkannt wird (Artikel mit Mengen), bevor es auf die Liste kommt.
import { formatQty, parseShoppingText } from '../lib/parser';
import { inAppBrowser, isIOS, micHelp, speechDeaf, speechSupported } from '../lib/speech';

export function DictateHint({ text, note, onClose, blocked, onTryMic }: { text: string; note: string; onClose: () => void; blocked?: boolean; onTryMic?: () => void }) {
  const parsed = text.trim() ? parseShoppingText(text) : [];
  return (
    <div class="dictate" role="status" aria-live="polite">
      <div class="row between">
        <strong>🎤 {note}</strong>
        <button class="link" onClick={onClose} aria-label="Hinweis schließen">✕</button>
      </div>
      {inAppBrowser() && !parsed.length && (
        <p class="small" data-testid="inapp-hint"><strong>Tipp:</strong> Die App ist gerade in einer anderen App geöffnet, dort geht die Spracheingabe oft nicht. Unten auf {isIOS() ? 'das Kompass-Symbol' : '„⋮“'} tippen und „In {isIOS() ? 'Safari' : 'Chrome'} öffnen“ wählen, am besten dann zum Homebildschirm hinzufügen.</p>
      )}
      {speechDeaf() && !blocked && !parsed.length && (
        <p class="small" data-testid="deaf-hint">Das iPhone hat die Spracheingabe der App gerade nicht angenommen (bekannter Fehler von Apple). Bis die App neu geöffnet ist, geht es so:</p>
      )}
      {blocked && !parsed.length && (
        <div class="mic-help" data-testid="mic-help">
          <p class="small"><strong>Mikrofon freigeben, dann geht die Spracheingabe direkt:</strong></p>
          <ol class="small">{micHelp().map((s) => <li key={s}>{s}</li>)}</ol>
          <p class="small muted">Bis dahin geht es auch so:</p>
        </div>
      )}
      {!parsed.length ? (
        <p class="small muted">
          {isIOS() ? 'Auf der Tastatur unten rechts (oder neben der Leertaste) auf das Mikrofon tippen' : 'Auf der Tastatur auf das Mikrofon tippen'} und z. B. „zwei Liter Milch, Brot und zehn Eier“ sagen. Danach auf „Fertig“ bzw. ↵ tippen.
        </p>
      ) : (
        <>
          <p class="small muted">Kommt auf die Liste:</p>
          <div class="chips preview">
            {parsed.map((p, i) => <span class="chip on" key={i}>{p.qty !== 1 || p.unit !== 'Stk' ? `${formatQty(p.qty, p.unit)} ` : ''}{p.name}</span>)}
          </div>
        </>
      )}
      {!parsed.length && onTryMic && !blocked && speechSupported() && (
        <button class="btn soft small try-mic" onClick={onTryMic} data-testid="try-mic">🎤 Lieber direkt in die App sprechen</button>
      )}
    </div>
  );
}
