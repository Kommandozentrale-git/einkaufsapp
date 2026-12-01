// Firebase-Backend: Konten, Haushalte und Echtzeit-Abgleich der Liste. Offline-fähig.
import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, signInAnonymously, signOut, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, collection, onSnapshot, setDoc, updateDoc, deleteDoc, getDoc, writeBatch,
  arrayUnion, arrayRemove, serverTimestamp, deleteField, connectFirestoreEmulator,
} from 'firebase/firestore';
import type { Backend, Household, ItemDoc, User, Unsub } from './backend';
import { DEFAULT_PLACES, FriendlyError, friendlyAuthError, randomCode, saveName, savedName } from './backend';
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

const debug = typeof location !== 'undefined' && location.search.includes('debug');

export class FirebaseBackend implements Backend {
  readonly mode = 'firebase' as const;
  private auth;
  private db;

  constructor(config: FirebaseConfig, emulatorHost?: string) {
    const app = initializeApp(config);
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
    if (u) await deleteDoc(doc(this.db, 'users', u.uid)).catch(() => undefined);
    await signOut(this.auth);
  }

  watchHouseholdId(uid: string, cb: (hid: string | null) => void): Unsub {
    // Direkt nach der Anmeldung kann der erste Zugriff noch ohne Anmeldedaten ankommen.
    // Dann nicht aufgeben, sondern kurz warten und neu verbinden.
    let unsub: Unsub = () => undefined;
    let stopped = false;
    let attempt = 0;
    const connect = () => {
      unsub = onSnapshot(doc(this.db, 'users', uid), (s) => {
        attempt = 0;
        cb((s.data()?.householdId as string) ?? null);
      }, (e) => {
        if (debug) console.log('DBG users-listener-error', e.code);
        if (stopped) return;
        attempt++;
        if (attempt > 8) { cb(null); return; }
        setTimeout(() => { if (!stopped) connect(); }, Math.min(500 * attempt, 3000));
      });
    };
    connect();
    return () => { stopped = true; unsub(); };
  }
  async createHousehold(user: User, name: string) {
    if (debug) console.log('DBG create start', user.uid);
    const ref = doc(collection(this.db, 'households'));
    const code = randomCode(8);
    await setDoc(ref, {
      name, code, members: [user.uid], memberNames: { [user.uid]: user.name },
      places: DEFAULT_PLACES, selectedStores: [], maxStores: 2, createdAt: serverTimestamp(),
    });
    await setDoc(doc(this.db, 'invites', code), { hid: ref.id, createdBy: user.uid, createdAt: serverTimestamp() });
    await setDoc(doc(this.db, 'users', user.uid), { householdId: ref.id });
    if (debug) console.log('DBG create done', ref.id);
    return ref.id;
  }
  async joinHousehold(user: User, code: string) {
    const c = code.trim().toUpperCase();
    const inv = await getDoc(doc(this.db, 'invites', c)).catch(() => null);
    if (!inv || !inv.exists()) throw new FriendlyError('Diesen Einladungscode gibt es nicht.');
    const hid = inv.data().hid as string;
    saveName(user.name);
    await updateDoc(doc(this.db, 'households', hid), {
      members: arrayUnion(user.uid),
      [`memberNames.${user.uid}`]: user.name,
      joinCode: c,
    });
    await setDoc(doc(this.db, 'users', user.uid), { householdId: hid });
    if (debug) console.log('DBG join done', hid);
    return hid;
  }
  async leaveHousehold(user: User, hid: string) {
    await updateDoc(doc(this.db, 'households', hid), {
      members: arrayRemove(user.uid),
      [`memberNames.${user.uid}`]: deleteField(),
    }).catch(() => undefined);
    await deleteDoc(doc(this.db, 'users', user.uid));
  }
  watchHousehold(hid: string, cb: (h: Household | null) => void): Unsub {
    return onSnapshot(doc(this.db, 'households', hid), (s) => {
      const d = s.data();
      cb(d ? {
        id: hid, name: d.name, code: d.code ?? '', members: d.members ?? [], memberNames: d.memberNames ?? {},
        places: d.places ?? DEFAULT_PLACES, selectedStores: d.selectedStores ?? [], maxStores: d.maxStores ?? 2,
      } : null);
    }, () => cb(null));
  }
  async updateHousehold(hid: string, patch: Partial<Household>) {
    await updateDoc(doc(this.db, 'households', hid), patch as Record<string, never>);
  }
  async renewCode(hid: string, uid: string, oldCode: string) {
    const code = randomCode(8);
    await setDoc(doc(this.db, 'invites', code), { hid, createdBy: uid, createdAt: serverTimestamp() });
    await updateDoc(doc(this.db, 'households', hid), { code });
    if (oldCode) await deleteDoc(doc(this.db, 'invites', oldCode)).catch(() => undefined);
    return code;
  }

  watchItems(hid: string, cb: (items: ItemDoc[]) => void): Unsub {
    return onSnapshot(collection(this.db, 'households', hid, 'items'), (s) => {
      cb(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ItemDoc, 'id'>) })).sort((a, b) => a.createdAt - b.createdAt));
    });
  }
  async addItems(hid: string, uid: string, items: { name: string; qty: number; unit: ItemDoc['unit'] }[]) {
    const batch = writeBatch(this.db);
    let t = Date.now();
    for (const it of items) {
      batch.set(doc(collection(this.db, 'households', hid, 'items')), { ...it, done: false, addedBy: uid, createdAt: t++ });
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
  watchPrices(hid: string, cb: (p: KnownPrice[]) => void): Unsub {
    return onSnapshot(collection(this.db, 'households', hid, 'prices'), (s) => cb(s.docs.map((d) => d.data() as KnownPrice)));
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
