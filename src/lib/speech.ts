// Spracheingabe über die Web Speech API (Deutsch). Gibt null zurück, wenn der Browser sie nicht kann.
type Rec = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export function speechSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface Listening { stop(): void }

const FAIL_KEY = 'einkaufsapp-sprache-tastatur';
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => (navigator as unknown as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;

/** Tastatur-Diktat nur, wenn die Spracherkennung der App fehlt oder zweimal hintereinander stumm blieb. */
export function preferKeyboard(): boolean {
  if (!speechSupported()) return true;
  // Erst nach zwei stummen Versuchen hintereinander, und nur für drei Tage: ein einzelner Aussetzer sperrt das Mikrofon der App nicht mehr dauerhaft
  const f = failures();
  if (f.n >= 2 && Date.now() - f.t < 3 * 864e5) return true;
  // Sonst immer zuerst direkt in die App sprechen (auch als Homebildschirm-App auf dem iPhone).
  // Bleibt es stumm, hilft der Hinweis mit dem Tastatur-Mikrofon weiter.
  return false;
}
function failures(): { n: number; t: number } {
  try {
    const v = localStorage.getItem(FAIL_KEY);
    if (!v) return { n: 0, t: 0 };
    if (v === '1') return { n: 1, t: Date.now() }; // alter Eintrag: zählt nur noch als ein Versuch
    const o = JSON.parse(v) as { n?: number; t?: number };
    return { n: o.n ?? 0, t: o.t ?? 0 };
  } catch { return { n: 0, t: 0 }; }
}
export function rememberSpeechFailed() {
  try { localStorage.setItem(FAIL_KEY, JSON.stringify({ n: failures().n + 1, t: Date.now() })); } catch { /* egal */ }
}
export function forgetSpeechFailed() {
  try { localStorage.removeItem(FAIL_KEY); } catch { /* egal */ }
}

// Aufnahmen in diesem App-Start und ob das iPhone-Mikrofon der App „hängt“
let sessions = 0;
let deaf = false;
/** iPhone-Fehler (WebKit 321436): nach einer Aufnahme bleibt jede weitere stumm, bis die App neu startet. */
export const speechDeaf = () => deaf;

export function listen(handlers: {
  onText: (text: string, final: boolean) => void;
  onEnd: (finalText: string) => void;
  onError: (message: string, code: string) => void;
  /** Ende ohne ein einziges erkanntes Wort (z. B. iPhone-Homebildschirm-App) */
  onNothing?: () => void;
}): Listening | null {
  const w = window as unknown as Record<string, new () => Rec>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const ios = isIOS();
  let rec: Rec | null = null;
  let finalText = '';
  let interim = '';
  let heard = false;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const text = () => [finalText, interim.trim()].filter(Boolean).join(', ');
  const finish = (nothing: boolean) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (nothing && handlers.onNothing) handlers.onNothing();
    else handlers.onEnd(text());
  };
  // Vor dem ersten Wort großzügig warten, danach nach 2,5 s Pause beenden.
  // iPhone: die Aufnahme nie selbst abbrechen (stop/abort), sonst bleibt jede weitere stumm.
  // Dort beenden wir nur die Anzeige; die Aufnahme endet von selbst.
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!ios) { rec?.stop(); return; }
      if (!heard) deaf = true; // keine Rückmeldung vom iPhone: Mikrofon der App hängt
      finish(!heard);
    }, heard ? 2500 : 9000);
  };
  const begin = () => {
    if (done) return;
    const r = new Ctor();
    rec = r;
    r.lang = 'de-DE';
    r.interimResults = true;
    // iOS kommt mit Daueraufnahme schlecht zurecht
    r.continuous = !ios;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      if (done) return;
      heard = true;
      deaf = false;
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i];
        if (x.isFinal) finalText += (finalText ? ', ' : '') + x[0].transcript.trim();
        else interim += x[0].transcript;
      }
      handlers.onText(text(), !interim);
      arm();
    };
    r.onerror = (e) => {
      if (done) return;
      const map: Record<string, string> = {
        'not-allowed': 'Bitte erlaube den Zugriff aufs Mikrofon in den Einstellungen.',
        'service-not-allowed': 'Spracheingabe ist hier nicht verfügbar. Nutze das Mikrofon der Tastatur.',
        'no-speech': 'Ich habe nichts gehört. Bitte noch einmal.',
        'network': 'Für die Spracheingabe wird Internet gebraucht.',
        'audio-capture': 'Kein Mikrofon gefunden.',
      };
      if (e.error === 'aborted') return;
      done = true;
      clearTimeout(timer);
      handlers.onError(map[e.error] ?? 'Spracheingabe hat nicht geklappt.', e.error);
    };
    r.onend = () => finish(!heard);
    try { r.start(); } catch { finish(true); return; }
    arm();
  };
  // iPhone ab der zweiten Aufnahme: erst ein kurzes gesprochenes „Ja?“, dann aufnehmen.
  // So bleibt die Spracheingabe der App laut WebKit-Fehlerbericht 321436 auch beim zweiten Mal wach.
  const synth = (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  if (ios && sessions > 0 && synth && typeof SpeechSynthesisUtterance !== 'undefined') {
    let started = false;
    const go = () => { if (!started) { started = true; begin(); } };
    try {
      const u = new SpeechSynthesisUtterance('Ja?');
      u.lang = 'de-DE'; u.rate = 1.2; u.volume = 0.7;
      u.onend = go; u.onerror = go;
      synth.speak(u);
      setTimeout(go, 2500);
    } catch { go(); }
  } else begin();
  sessions++;
  return {
    stop: () => {
      // Antippen beendet: auf dem iPhone nur die Anzeige (siehe oben), sonst die Aufnahme; das letzte Wort kommt dann noch an
      if (ios || !rec) { finish(false); return; }
      rec.stop();
      clearTimeout(timer);
      timer = setTimeout(() => finish(false), 1500);
    },
  };
}

/** Ist das Mikrofon für die Seite gesperrt? (nicht jeder Browser kann das beantworten) */
export async function micDenied(): Promise<boolean> {
  try {
    const p = await (navigator.permissions as Permissions | undefined)?.query({ name: 'microphone' as PermissionName });
    return p?.state === 'denied';
  } catch { return false; }
}

/** Schritte, um das Mikrofon freizugeben, passend zum Gerät. */
export function micHelp(): string[] {
  const app = standalone();
  if (isIOS()) return ['iPhone-Einstellungen öffnen', '„Apps“ → „Safari“ → „Mikrofon“ → „Erlauben“ wählen', 'Diese App ganz schließen und neu öffnen'];
  if (app) return ['Lange auf das Symbol der Einkaufs-App drücken → „App-Info“ (ⓘ)', '„Berechtigungen“ → „Mikrofon“ → „Zulassen“', 'App neu öffnen und noch einmal aufs Mikrofon tippen'];
  return ['Oben links neben der Adresse auf das Symbol (Schloss oder Regler) tippen', '„Berechtigungen“ bzw. „Mikrofon“ → „Zulassen“', 'Seite neu laden und noch einmal aufs Mikrofon tippen'];
}

/** Läuft die Seite im eingebauten Browser einer anderen App (z. B. Link aus einem Chat geöffnet)? Dort geht Spracheingabe meist nicht. */
export function inAppBrowser(): boolean {
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|Instagram|Line\/|WhatsApp|GSA\/|Snapchat|Pinterest|Twitter|LinkedInApp/i.test(ua)) return true;
  return isIOS() && !standalone() && !/Safari\//.test(ua);
}
