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
  const rec = new Ctor();
  rec.lang = 'de-DE';
  rec.interimResults = true;
  // iOS kommt mit Daueraufnahme schlecht zurecht
  rec.continuous = !isIOS();
  rec.maxAlternatives = 1;
  let finalText = '';
  let interim = '';
  let heard = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  // Vor dem ersten Wort großzügig warten, danach nach 2,5 s Pause beenden
  const resetSilence = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => rec.stop(), heard ? 2500 : 8000);
  };
  rec.onresult = (e) => {
    heard = true;
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += (finalText ? ', ' : '') + r[0].transcript.trim();
      else interim += r[0].transcript;
    }
    handlers.onText([finalText, interim.trim()].filter(Boolean).join(', '), !interim);
    resetSilence();
  };
  rec.onerror = (e) => {
    clearTimeout(silenceTimer);
    const map: Record<string, string> = {
      'not-allowed': 'Bitte erlaube den Zugriff aufs Mikrofon in den Einstellungen.',
      'service-not-allowed': 'Spracheingabe ist hier nicht verfügbar. Nutze das Mikrofon der Tastatur.',
      'no-speech': 'Ich habe nichts gehört. Bitte noch einmal.',
      'network': 'Für die Spracheingabe wird Internet gebraucht.',
      'audio-capture': 'Kein Mikrofon gefunden.',
    };
    errored = true;
    if (e.error !== 'aborted') handlers.onError(map[e.error] ?? 'Spracheingabe hat nicht geklappt.', e.error);
  };
  let errored = false;
  rec.onend = () => {
    clearTimeout(silenceTimer);
    const text = [finalText, interim.trim()].filter(Boolean).join(', ');
    if (!heard && !errored && handlers.onNothing) handlers.onNothing();
    else handlers.onEnd(text);
  };
  try {
    rec.start();
    resetSilence();
  } catch {
    return null;
  }
  return { stop: () => rec.stop() };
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
