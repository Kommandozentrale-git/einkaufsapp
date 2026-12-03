// Gemeinsame Schnittstelle für Daten und Anmeldung. Firebase im Betrieb, lokaler Speicher für Tests und Vorschau.
import type { Unit } from './parser';
import type { Place, KnownPrice, ItemPick } from './savings';

export interface User { uid: string; name: string }

export interface Household {
  id: string;
  name: string;
  code: string;
  members: string[];
  memberNames: Record<string, string>;
  places: Place[];
  selectedStores: string[];
  maxStores: number;
  /** Was der Haushalt schon gekauft hat: für Schnellauswahl und Vorschläge. */
  history: Record<string, HistoryEntry>;
  /** Gelernte Reihenfolge der Warengruppen je Geschäft (beim Abhaken im Einkaufsmodus) */
  shopOrder?: Record<string, string[]>;
  /** Ausgaben je Monat ("2026-12"): geschätzt aus Angeboten bzw. eigenen Preisen beim Abhaken */
  spend?: Record<string, { total: number; saved: number; n: number }>;
  /** Monatsbudget in Euro (optional) */
  budget?: number | null;
  /** Eingelesene Kassenbons je Monat ("2026-12") und Bon-Kennung */
  bons?: Record<string, Record<string, import('./bons').Bon>>;
  /** Eure Berichtigungen der Warengruppe je Bon-Artikel */
  bonCats?: Record<string, string>;
  /** Wo es einen Artikel laut Kassenbon zuletzt gab (Schlüssel: Oberbegriff) */
  bonWhere?: Record<string, { store: string; price: number; at: number }>;
  /** Wer ist gerade im Laden? */
  inStore?: { uid: string; name: string; store?: string; at: number } | null;
}

export interface HistoryEntry { name: string; unit: Unit; qty: number; n: number; t: number; pref?: Preference; /** zuletzt gekauft */ lb?: number; /** üblicher Abstand zwischen zwei Käufen in Tagen */ gap?: number; /** Anzahl Käufe */ nb?: number }

/** Was der Haushalt bei diesem Artikel zuletzt genau gewählt hat (Produkt, Geschäft, Sorte). */
export interface Preference { title?: string; store?: string; chain?: string; note?: string }

export function historyKey(name: string): string {
  return name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'x';
}

export interface ItemDoc {
  id: string;
  name: string;
  qty: number;
  unit: Unit;
  done: boolean;
  addedBy: string;
  createdAt: number;
  /** Fest gewähltes Produkt und Geschäft; fehlt = günstigstes passendes Angebot */
  pick?: ItemPick | null;
  /** Freie Angabe zur Sorte oder Marke, z. B. "jung, am Stück" */
  note?: string;
  /** Wer holt es? (uid) */
  who?: string | null;
}

/** Lieblingsprodukt des Haushalts, z. B. per Strichcode-Foto angelegt. */
export interface FavoriteDoc {
  id: string;
  name: string;
  brand?: string;
  /** Strichcode (EAN), wenn bekannt */
  code?: string;
  /** Packungsgröße laut Produktdatenbank, z. B. "1 l" */
  quantity?: string;
  /** Kleines Bild: eigenes Foto (verkleinert) oder Bild aus der Produktdatenbank */
  image?: string;
  /** Läden, in denen es das Produkt laut Produktdatenbank gibt */
  stores?: string[];
  /** true: nur genau diese Marke; false: auch ähnliche anderer Marken; fehlt: noch nicht gefragt */
  onlyBrand?: boolean;
  /** zuletzt bezahlt laut Kassenbon */
  paid?: { price: number; store?: string; at: number };
  /** so oft auf Kassenbons gesehen */
  bought?: number;
  /** 'bon': vom Kassenbon übernommen */
  source?: 'bon';
  addedBy: string;
  createdAt: number;
}

export type Unsub = () => void;

export interface Backend {
  readonly mode: 'firebase' | 'local';
  /** Angemeldetes Gerät (anonym, ohne E-Mail). */
  onAuth(cb: (u: User | null) => void): Unsub;
  /** Meldet das Gerät anonym an und merkt sich den Namen. */
  start(name: string): Promise<User>;
  /** Meldet dieses Gerät ab. Mit dem Haushaltscode kommt man wieder hinein. */
  signOut(): Promise<void>;

  watchHouseholdId(uid: string, cb: (hid: string | null) => void): Unsub;
  createHousehold(user: User, name: string, ownCode?: string): Promise<string>;
  joinHousehold(user: User, code: string): Promise<string>;
  /** Erzeugt einen neuen Haushaltscode, der alte gilt danach nicht mehr. */
  renewCode(hid: string, uid: string, oldCode: string, ownCode?: string): Promise<string>;
  leaveHousehold(user: User, hid: string): Promise<void>;
  watchHousehold(hid: string, cb: (h: Household | null) => void): Unsub;
  updateHousehold(hid: string, patch: Partial<Pick<Household, 'name' | 'places' | 'selectedStores' | 'maxStores' | 'shopOrder' | 'budget' | 'inStore'>>): Promise<void>;
  /** Einzelne Felder im Haushalt setzen (Pfad mit Punkten, null = löschen) und Zahlen hochzählen. */
  bump(hid: string, set: Record<string, unknown>, inc?: Record<string, number>): Promise<void>;

  watchItems(hid: string, cb: (items: ItemDoc[]) => void): Unsub;
  addItems(hid: string, uid: string, items: { name: string; qty: number; unit: Unit; note?: string; pick?: ItemPick | null }[]): Promise<void>;
  /** Merkt sich die Wahl (Produkt, Geschäft, Sorte) für das nächste Mal. */
  rememberChoice(hid: string, name: string, pref: Preference | null): Promise<void>;
  updateItem(hid: string, id: string, patch: Partial<Omit<ItemDoc, 'id'>>): Promise<void>;
  deleteItems(hid: string, ids: string[]): Promise<void>;
  /** Stellt gelöschte Artikel wieder her (Rückgängig). */
  restoreItems(hid: string, items: ItemDoc[]): Promise<void>;
  /** Merkt sich hinzugefügte Artikel für die Schnellauswahl. */
  recordHistory(hid: string, items: { name: string; qty: number; unit: Unit }[]): Promise<void>;

  watchPrices(hid: string, cb: (p: KnownPrice[]) => void): Unsub;
  setPrice(hid: string, key: string, p: KnownPrice | null): Promise<void>;

  watchFavorites(hid: string, cb: (f: FavoriteDoc[]) => void): Unsub;
  addFavorite(hid: string, f: Omit<FavoriteDoc, 'id'>): Promise<string>;
  updateFavorite(hid: string, id: string, patch: Partial<Omit<FavoriteDoc, 'id'>>): Promise<void>;
  deleteFavorite(hid: string, id: string): Promise<void>;

  /** Optional: Bild mit KI (Gemini über Firebase) auswerten, Antwort als JSON-Text. Nur mit Firebase. */
  askGemini?(prompt: string, image: Blob): Promise<string>;

  /** Meldet Orte und Suchbegriffe an den täglichen Angebotsabruf. */
  requestOffers(plz: string, terms: string[]): Promise<void>;
}

export const DEFAULT_PLACES: Place[] = [
  { plz: '97461', name: 'Hofheim i. UFr.', active: true },
  { plz: '97437', name: 'Haßfurt', active: true },
];

/** Selbst gewählter Code, merkbar wie eine PIN, aber nicht leicht zu erraten: Wort plus mindestens 4 Ziffern. */
export function checkOwnCode(raw: string): { code?: string; error?: string } {
  const c = raw.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS').replace(/[^A-Z0-9]/g, '');
  const letters = (c.match(/[A-Z]/g) ?? []).length;
  const digits = (c.match(/[0-9]/g) ?? []).length;
  if (c.length < 8 || c.length > 20 || letters < 3 || digits < 4) return { error: 'Bitte ein Wort und mindestens 4 Ziffern, z. B. SONNE4711 (8 bis 20 Zeichen).' };
  const num = c.replace(/[A-Z]/g, '');
  if (/^(\d)\1+$/.test(num) || ['0123', '1234', '2345', '3456', '4567', '5678', '6789', '9876', '4321'].includes(num)) return { error: 'Die Ziffern sind zu leicht zu erraten. Nimm z. B. ein Geburtsdatum oder eine andere Zahl.' };
  return { code: c };
}
export function cleanCode(raw: string): string {
  return raw.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS').replace(/[^A-Z0-9]/g, '').slice(0, 20);
}

export function randomCode(len = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

export class FriendlyError extends Error {}

export const NAME_KEY = 'einkaufsapp-name';
export function savedName(): string {
  try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; }
}
export function saveName(n: string) {
  try { localStorage.setItem(NAME_KEY, n); } catch { /* egal */ }
}

export function friendlyAuthError(code: string): string {
  switch (code) {
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation': return 'Die Anmeldung ist in Firebase noch nicht freigeschaltet (Anonym aktivieren).';
    case 'auth/too-many-requests': return 'Zu viele Versuche. Bitte kurz warten.';
    case 'auth/network-request-failed': return 'Keine Internetverbindung.';
    default: return 'Das hat nicht geklappt. Bitte noch einmal versuchen.';
  }
}
