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

export function listen(handlers: {
  onText: (text: string, final: boolean) => void;
  onEnd: (finalText: string) => void;
  onError: (message: string) => void;
}): Listening | null {
  const w = window as unknown as Record<string, new () => Rec>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = 'de-DE';
  rec.interimResults = true;
  rec.continuous = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  let interim = '';
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const resetSilence = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => rec.stop(), 2500);
  };
  rec.onresult = (e) => {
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
    if (e.error !== 'aborted') handlers.onError(map[e.error] ?? 'Spracheingabe hat nicht geklappt.');
  };
  rec.onend = () => {
    clearTimeout(silenceTimer);
    const text = [finalText, interim.trim()].filter(Boolean).join(', ');
    handlers.onEnd(text);
  };
  try {
    rec.start();
    resetSilence();
  } catch {
    return null;
  }
  return { stop: () => rec.stop() };
}
