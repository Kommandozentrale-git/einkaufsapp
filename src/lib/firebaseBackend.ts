// Firebase-Backend: Konten, Haushalte und Echtzeit-Abgleich der Liste. Offline-fähig.
import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, signOut, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, collection, onSnapshot, setDoc, updateDoc, deleteDoc, getDoc, writeBatch,
  arrayUnion, arrayRemove, serverTimestamp, deleteField, connectFirestoreEmulator, increment,
} from 'firebase/firestore';
import type { Backend, FavoriteDoc, Household, ItemDoc, User, Unsub } from './backend';
import { DEFAULT_PLACES, FriendlyError, cleanCode, friendlyAuthError, historyKey, randomCode, saveName, savedName } from './backend';
import type { KnownPrice } from './savings';

export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

function wrapAuth<T>(p: Promise<T>): Promise<T> {
  return p.catch((e: { code?: string }) => {
    throw new FriendlyError(friendlyAuthError(e?.code ?? ''));
  });
}

const HID_KEY = 'einkaufsapp-hid-';

/** Listener, der sich nach einem Fehler (z. B. direkt nach dem Beitreten) selbst neu verbindet. */
function resilient(start: (onErr: (e: unknown) => void) => Unsub): Unsub {
  let unsub: Unsub = () => undefined;
  let stopped = false;
  let attempt = 0;
  const connect = () => {
    unsub = start(() => {
      if (stopped) return;
      attempt = Math.min(attempt + 1, 6);
      setTimeout(() => { if (!stopped) connect(); }, 500 * attempt);
    });
  };
  connect();
  return () => { stopped = true; unsub(); };
}
const debug = typeof location !== 'undefined' && location.search.includes('debug');

export class FirebaseBackend implements Backend {
  readonly mode = 'firebase' as const;
  private auth;
  private app;
  private db;

  constructor(config: FirebaseConfig, emulatorHost?: string) {
    const app = initializeApp(config);
    this.app = app;
    this.auth = getAuth(app);
    this.auth.languageCode = 'de';
    this.db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
    if (emulatorHost) {
      connectAuthEmulator(this.auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
      connectFirestoreEmulator(this.db, emulatorHost, 8080);
    }
  }

  onAuth(cb: (u: User | null) => void): Unsub {
    return onAuthStateChanged(this.auth, (u) => cb(u ? { uid: u.uid, name: savedName() || 'Ich' } : null));
  }
  async start(name: string) {
    saveName(name.trim());
    const u = this.auth.currentUser ?? (await wrapAuth(signInAnonymously(this.auth))).user;
    return { uid: u.uid, name: name.trim() };
  }
  async signOut() {
    const u = this.auth.currentUser;
    if (u) this.setLocalHid(u.uid, null);
    await signOut(this.auth);
  }

  // Welcher Haushalt zu diesem Gerät gehört, merkt sich das Gerät selbst.
  // Ob man (noch) Mitglied ist, entscheidet der Haushalt selbst (siehe watchHousehold).
  private hidListeners = new Set<(hid: string | null) => void>();
  private setLocalHid(uid: string, hid: string | null) {
    try {
      if (hid) localStorage.setItem(HID_KEY + uid, hid); else localStorage.removeItem(HID_KEY + uid);
    } catch { /* privater Modus */ }
    this.hidListeners.forEach((l) => l(hid));
  }
  watchHouseholdId(uid: string, cb: (hid: string | null) => void): Unsub {
    let stored: string | null = null;
    try { stored = localStorage.getItem(HID_KEY + uid); } catch { /* egal */ }
    queueMicrotask(() => cb(stored));
    this.hidListeners.add(cb);
    return () => this.hidListeners.delete(cb);
  }
  private async freeCode(own?: string) {
    if (!own) return randomCode(8);
    const taken = await getDoc(doc(this.db, 'invites', own)).then((d) => d.exists()).catch(() => false);
    if (taken) throw new FriendlyError('Diesen Code gibt es schon. Bitte einen anderen wählen.');
    return own;
  }
  async createHousehold(user: User, name: string, ownCode?: string) {
    if (debug) console.log('DBG create start', user.uid);
    const code = await this.freeCode(ownCode);
    const ref = doc(collection(this.db, 'households'));
    await setDoc(ref, {
      name, code, members: [user.uid], memberNames: { [user.uid]: user.name },
      places: DEFAULT_PLACES, selectedStores: [], maxStores: 2, createdAt: serverTimestamp(),
    });
    await setDoc(doc(this.db, 'invites', code), { hid: ref.id, createdBy: user.uid, createdAt: serverTimestamp() });
    this.setLocalHid(user.uid, ref.id);
    if (debug) console.log('DBG create done', ref.id);
    return ref.id;
  }
  async joinHousehold(user: User, code: string) {
    const c = cleanCode(code);
    if (!c) throw new FriendlyError('Diesen Einladungscode gibt es nicht.');
    const inv = await getDoc(doc(this.db, 'invites', c)).catch(() => null);
    if (!inv || !inv.exists()) throw new FriendlyError('Diesen Einladungscode gibt es nicht.');
    const hid = inv.data().hid as string;
    saveName(user.name);
    if (debug) console.log('DBG join update household', hid);
    await updateDoc(doc(this.db, 'households', hid), {
      members: arrayUnion(user.uid),
      [`memberNames.${user.uid}`]: user.name,
      joinCode: c,
    });
    this.setLocalHid(user.uid, hid);
    if (debug) console.log('DBG join done', hid);
    return hid;
  }
  async leaveHousehold(user: User, hid: string) {
    await updateDoc(doc(this.db, 'households', hid), {
      members: arrayRemove(user.uid),
      [`memberNames.${user.uid}`]: deleteField(),
    }).catch(() => undefined);
    this.setLocalHid(user.uid, null);
  }
  watchHousehold(hid: string, cb: (h: Household | null) => void): Unsub {
    const ref = doc(this.db, 'households', hid);
    let unsub: Unsub = () => undefined;
    let stopped = false;
    let misses = 0;
    const uid = () => this.auth.currentUser?.uid ?? '';
    const gone = () => {
      // Erst nach mehreren Versuchen aufgeben: kurz nach dem Beitreten können Antworten veraltet sein
      misses++;
      if (misses >= 4) { this.setLocalHid(uid(), null); cb(null); return; }
      unsub();
      setTimeout(() => { if (!stopped) connect(); }, 800 * misses);
    };
    const connect = () => {
      unsub = onSnapshot(ref, (s) => {
        const d = s.data();
        if (!d || !(d.members ?? []).includes(uid())) { if (!s.metadata.fromCache) gone(); return; }
        misses = 0;
        cb({
          id: hid, name: d.name, code: d.code ?? '', members: d.members ?? [], memberNames: d.memberNames ?? {},
          places: d.places ?? DEFAULT_PLACES, selectedStores: d.selectedStores ?? [], maxStores: d.maxStores ?? 2, history: d.history ?? {}, shopOrder: d.shopOrder ?? {}, spend: d.spend ?? {}, budget: d.budget ?? null, inStore: d.inStore ?? null, bons: d.bons ?? {}, bonCats: d.bonCats ?? {}, bonWhere: d.bonWhere ?? {},
        });
      }, (e) => { if (debug) console.log('DBG household-error', e.code); if (!stopped) gone(); });
    };
    connect();
    return () => { stopped = true; unsub(); };
  }
  async updateHousehold(hid: string, patch: Partial<Household>) {
    await updateDoc(doc(this.db, 'households', hid), patch as Record<string, never>);
  }
  async bump(hid: string, set: Record<string, unknown>, inc: Record<string, number> = {}) {
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(set)) patch[k] = v === null ? deleteField() : v;
    for (const [k, v] of Object.entries(inc)) patch[k] = increment(v);
    if (Object.keys(patch).length) await updateDoc(doc(this.db, 'households', hid), patch as Record<string, never>).catch(() => undefined);
  }
  async renewCode(hid: string, uid: string, oldCode: string, ownCode?: string) {
    const code = await this.freeCode(ownCode);
    // Ein vergebener Code kann nicht überschrieben werden (Regeln erlauben kein Ändern)
    await setDoc(doc(this.db, 'invites', code), { hid, createdBy: uid, createdAt: serverTimestamp() }).catch(() => { throw new FriendlyError('Diesen Code gibt es schon. Bitte einen anderen wählen.'); });
    await updateDoc(doc(this.db, 'households', hid), { code });
    if (oldCode) await deleteDoc(doc(this.db, 'invites', oldCode)).catch(() => undefined);
    return code;
  }

  watchItems(hid: string, cb: (items: ItemDoc[]) => void): Unsub {
    return resilient((onErr) => onSnapshot(collection(this.db, 'households', hid, 'items'), (s) => {
      cb(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ItemDoc, 'id'>) })).sort((a, b) => a.createdAt - b.createdAt));
    }, onErr));
  }
  async addItems(hid: string, uid: string, items: { name: string; qty: number; unit: ItemDoc['unit'] }[]) {
    const batch = writeBatch(this.db);
    let t = Date.now();
    for (const it of items) {
      batch.set(doc(collection(this.db, 'households', hid, 'items')), JSON.parse(JSON.stringify({ ...it, done: false, addedBy: uid, createdAt: t++ })));
    }
    await batch.commit();
  }
  async updateItem(hid: string, id: string, patch: Partial<Omit<ItemDoc, 'id'>>) {
    await updateDoc(doc(this.db, 'households', hid, 'items', id), patch);
  }
  async deleteItems(hid: string, ids: string[]) {
    const batch = writeBatch(this.db);
    for (const id of ids) batch.delete(doc(this.db, 'households', hid, 'items', id));
    await batch.commit();
  }
  async restoreItems(hid: string, items: ItemDoc[]) {
    const batch = writeBatch(this.db);
    for (const { id, ...rest } of items) batch.set(doc(this.db, 'households', hid, 'items', id), rest);
    await batch.commit();
  }
  async recordHistory(hid: string, items: { name: string; qty: number; unit: ItemDoc['unit'] }[]) {
    const patch: Record<string, unknown> = {};
    for (const it of items) {
      const k = historyKey(it.name);
      patch[`history.${k}.name`] = it.name;
      patch[`history.${k}.unit`] = it.unit;
      patch[`history.${k}.qty`] = it.qty;
      patch[`history.${k}.n`] = increment(1);
      patch[`history.${k}.t`] = Date.now();
    }
    await updateDoc(doc(this.db, 'households', hid), patch as Record<string, never>).catch(() => undefined);
  }
  async rememberChoice(hid: string, name: string, pref: import('./backend').Preference | null) {
    const k = historyKey(name);
    await updateDoc(doc(this.db, 'households', hid), { [`history.${k}.name`]: name, [`history.${k}.pref`]: pref ? JSON.parse(JSON.stringify(pref)) : deleteField() } as Record<string, never>).catch(() => undefined);
  }
  /** KI-Erkennung über Firebase AI Logic (Gemini Developer API, Schlüssel bleibt bei Google). */
  async askGemini(prompt: string, image: Blob): Promise<string> {
    const { getAI, getGenerativeModel, GoogleAIBackend } = await import('firebase/ai');
    const ai = getAI(this.app, { backend: new GoogleAIBackend() });
    const model = getGenerativeModel(ai, { model: 'gemini-2.5-flash', generationConfig: { responseMimeType: 'application/json', temperature: 0 } });
    const data = await blobToBase64(image);
    const res = await model.generateContent([prompt, { inlineData: { data, mimeType: image.type || 'image/jpeg' } }]);
    return res.response.text();
  }
  watchFavorites(hid: string, cb: (f: FavoriteDoc[]) => void): Unsub {
    return resilient((onErr) => onSnapshot(collection(this.db, 'households', hid, 'favorites'), (s) => cb(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FavoriteDoc, 'id'>) })).sort((a, b) => b.createdAt - a.createdAt)), onErr));
  }
  async addFavorite(hid: string, f: Omit<FavoriteDoc, 'id'>) {
    const ref = doc(collection(this.db, 'households', hid, 'favorites'));
    await setDoc(ref, JSON.parse(JSON.stringify(f)));
    return ref.id;
  }
  async updateFavorite(hid: string, id: string, patch: Partial<Omit<FavoriteDoc, 'id'>>) {
    await updateDoc(doc(this.db, 'households', hid, 'favorites', id), JSON.parse(JSON.stringify(patch)));
  }
  async deleteFavorite(hid: string, id: string) {
    await deleteDoc(doc(this.db, 'households', hid, 'favorites', id));
  }
  watchPrices(hid: string, cb: (p: KnownPrice[]) => void): Unsub {
    return resilient((onErr) => onSnapshot(collection(this.db, 'households', hid, 'prices'), (s) => cb(s.docs.map((d) => d.data() as KnownPrice)), onErr));
  }
  async setPrice(hid: string, key: string, p: KnownPrice | null) {
    const ref = doc(this.db, 'households', hid, 'prices', key);
    if (p) await setDoc(ref, p); else await deleteDoc(ref);
  }
  async requestOffers(plz: string, terms: string[]) {
    if (!/^\d{5}$/.test(plz)) return;
    await setDoc(doc(this.db, 'offerRequests', plz), {
      plz, terms: arrayUnion(...terms.slice(0, 50)), updatedAt: serverTimestamp(),
    }, { merge: true }).catch(() => undefined);
  }
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => fail(r.error);
    r.readAsDataURL(b);
  });
}
