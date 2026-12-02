// Lokaler Speicher als Backend: für Vorschau ohne Firebase und für automatische Tests.
// Synchronisiert zwischen Tabs desselben Browsers über das storage-Event.
import type { Backend, FavoriteDoc, Household, ItemDoc, User, Unsub } from './backend';
import { DEFAULT_PLACES, FriendlyError, cleanCode, historyKey, randomCode, saveName, savedName } from './backend';
import type { KnownPrice } from './savings';

interface DB {
  userHousehold: Record<string, string>;
  households: Record<string, Omit<Household, 'id'>>;
  items: Record<string, Record<string, Omit<ItemDoc, 'id'>>>;
  prices: Record<string, Record<string, KnownPrice>>;
  favorites: Record<string, Record<string, Omit<FavoriteDoc, 'id'>>>;
  invites: Record<string, { hid: string }>;
  offerRequests: Record<string, string[]>;
}

const KEY = 'einkaufsapp-local-db';
const SESSION_KEY = 'einkaufsapp-local-session';

function empty(): DB {
  return { userHousehold: {}, households: {}, items: {}, prices: {}, favorites: {}, invites: {}, offerRequests: {} };
}

export class LocalBackend implements Backend {
  readonly mode = 'local' as const;
  private listeners = new Set<() => void>();

  constructor() {
    window.addEventListener('storage', (e) => {
      if (e.key === KEY || e.key === SESSION_KEY) this.emit();
    });
  }

  private load(): DB {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? { ...empty(), ...JSON.parse(raw) } : empty();
    } catch {
      return empty();
    }
  }
  private save(db: DB) {
    localStorage.setItem(KEY, JSON.stringify(db));
    this.emit();
  }
  private session(): string | null {
    try { return localStorage.getItem(SESSION_KEY); } catch { return null; }
  }
  private setSession(uid: string | null) {
    if (uid) localStorage.setItem(SESSION_KEY, uid); else localStorage.removeItem(SESSION_KEY);
    this.emit();
  }
  private emit() {
    queueMicrotask(() => this.listeners.forEach((l) => l()));
  }
  private sub(fn: () => void): Unsub {
    const l = () => fn();
    this.listeners.add(l);
    queueMicrotask(l);
    return () => this.listeners.delete(l);
  }

  onAuth(cb: (u: User | null) => void): Unsub {
    let last = '';
    return this.sub(() => {
      const uid = this.session();
      const sig = uid ?? 'none';
      if (sig === last) return;
      last = sig;
      cb(uid ? { uid, name: savedName() || 'Ich' } : null);
    });
  }
  async start(name: string) {
    saveName(name.trim());
    const uid = this.session() ?? 'u_' + randomCode(12);
    this.setSession(uid);
    return { uid, name: name.trim() };
  }
  async signOut() {
    const uid = this.session();
    if (uid) {
      const db = this.load();
      delete db.userHousehold[uid];
      this.save(db);
    }
    this.setSession(null);
  }

  watchHouseholdId(uid: string, cb: (hid: string | null) => void): Unsub {
    return this.sub(() => cb(this.load().userHousehold[uid] ?? null));
  }
  async createHousehold(user: User, name: string, ownCode?: string) {
    const db = this.load();
    if (ownCode && db.invites[ownCode]) throw new FriendlyError('Diesen Code gibt es schon. Bitte einen anderen wählen.');
    const hid = 'h_' + randomCode(16);
    const code = ownCode || randomCode(8);
    db.invites[code] = { hid };
    db.households[hid] = {
      name, code, members: [user.uid], memberNames: { [user.uid]: user.name },
      places: DEFAULT_PLACES, selectedStores: [], maxStores: 2, history: {},
    };
    db.userHousehold[user.uid] = hid;
    this.save(db);
    return hid;
  }
  async joinHousehold(user: User, code: string) {
    const db = this.load();
    const inv = db.invites[cleanCode(code)];
    if (!inv || !db.households[inv.hid]) throw new FriendlyError('Diesen Einladungscode gibt es nicht.');
    const h = db.households[inv.hid];
    if (!h.members.includes(user.uid)) h.members.push(user.uid);
    h.memberNames[user.uid] = user.name;
    db.userHousehold[user.uid] = inv.hid;
    this.save(db);
    return inv.hid;
  }
  async leaveHousehold(user: User, hid: string) {
    const db = this.load();
    const h = db.households[hid];
    if (h) {
      h.members = h.members.filter((m) => m !== user.uid);
      delete h.memberNames[user.uid];
    }
    delete db.userHousehold[user.uid];
    this.save(db);
  }
  watchHousehold(hid: string, cb: (h: Household | null) => void): Unsub {
    let last = '';
    return this.sub(() => {
      const h = this.load().households[hid];
      const s = JSON.stringify(h ?? null);
      if (s === last) return;
      last = s;
      cb(h ? { id: hid, ...h, history: h.history ?? {} } : null);
    });
  }
  async updateHousehold(hid: string, patch: Partial<Household>) {
    const db = this.load();
    if (!db.households[hid]) return;
    db.households[hid] = { ...db.households[hid], ...patch };
    this.save(db);
  }
  async bump(hid: string, set: Record<string, unknown>, inc: Record<string, number> = {}) {
    const db = this.load();
    const h = db.households[hid] as unknown as Record<string, unknown>;
    if (!h) return;
    const walk = (path: string, fn: (o: Record<string, unknown>, k: string) => void) => {
      const parts = path.split('.');
      let o = h;
      for (const p of parts.slice(0, -1)) { if (typeof o[p] !== 'object' || o[p] === null) o[p] = {}; o = o[p] as Record<string, unknown>; }
      fn(o, parts[parts.length - 1]);
    };
    for (const [k, v] of Object.entries(set)) walk(k, (o, last) => { if (v === null) delete o[last]; else o[last] = v; });
    for (const [k, v] of Object.entries(inc)) walk(k, (o, last) => { o[last] = (typeof o[last] === 'number' ? (o[last] as number) : 0) + v; });
    this.save(db);
  }
  async renewCode(hid: string, _uid: string, oldCode: string, ownCode?: string) {
    const db = this.load();
    if (ownCode && db.invites[ownCode]) throw new FriendlyError('Diesen Code gibt es schon. Bitte einen anderen wählen.');
    const code = ownCode || randomCode(8);
    delete db.invites[oldCode];
    db.invites[code] = { hid };
    if (db.households[hid]) db.households[hid].code = code;
    this.save(db);
    return code;
  }

  watchItems(hid: string, cb: (items: ItemDoc[]) => void): Unsub {
    let last = '';
    return this.sub(() => {
      const items = this.load().items[hid] ?? {};
      const s = JSON.stringify(items);
      if (s === last) return;
      last = s;
      cb(Object.entries(items).map(([id, it]) => ({ id, ...it })).sort((a, b) => a.createdAt - b.createdAt));
    });
  }
  async addItems(hid: string, uid: string, items: { name: string; qty: number; unit: ItemDoc['unit'] }[]) {
    const db = this.load();
    db.items[hid] ??= {};
    let t = Date.now();
    for (const it of items) db.items[hid]['i_' + randomCode(12)] = { ...it, done: false, addedBy: uid, createdAt: t++ };
    this.save(db);
  }
  async updateItem(hid: string, id: string, patch: Partial<Omit<ItemDoc, 'id'>>) {
    const db = this.load();
    const it = db.items[hid]?.[id];
    if (!it) return;
    db.items[hid][id] = { ...it, ...patch };
    this.save(db);
  }
  async deleteItems(hid: string, ids: string[]) {
    const db = this.load();
    for (const id of ids) delete db.items[hid]?.[id];
    this.save(db);
  }
  async restoreItems(hid: string, items: ItemDoc[]) {
    const db = this.load();
    db.items[hid] ??= {};
    for (const { id, ...rest } of items) db.items[hid][id] = rest;
    this.save(db);
  }
  async recordHistory(hid: string, items: { name: string; qty: number; unit: ItemDoc['unit'] }[]) {
    const db = this.load();
    const h = db.households[hid];
    if (!h) return;
    h.history ??= {};
    for (const it of items) {
      const k = historyKey(it.name);
      const prev = h.history[k];
      h.history[k] = { name: it.name, unit: it.unit, qty: it.qty, n: (prev?.n ?? 0) + 1, t: Date.now() };
    }
    this.save(db);
  }
  async rememberChoice(hid: string, name: string, pref: import('./backend').Preference | null) {
    const db = this.load();
    const h = db.households[hid];
    if (!h) return;
    h.history ??= {};
    const k = historyKey(name);
    const cur = h.history[k] ?? { name, unit: 'Stk', qty: 1, n: 0, t: Date.now() };
    if (pref) cur.pref = JSON.parse(JSON.stringify(pref)); else delete cur.pref;
    h.history[k] = cur;
    this.save(db);
  }
  watchFavorites(hid: string, cb: (f: FavoriteDoc[]) => void): Unsub {
    let last = '';
    return this.sub(() => {
      const f = this.load().favorites[hid] ?? {};
      const s = JSON.stringify(f);
      if (s === last) return;
      last = s;
      cb(Object.entries(f).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.createdAt - a.createdAt));
    });
  }
  async addFavorite(hid: string, f: Omit<FavoriteDoc, 'id'>) {
    const db = this.load();
    const id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    db.favorites[hid] ??= {};
    db.favorites[hid][id] = JSON.parse(JSON.stringify(f));
    this.save(db);
    return id;
  }
  async updateFavorite(hid: string, id: string, patch: Partial<Omit<FavoriteDoc, 'id'>>) {
    const db = this.load();
    const cur = db.favorites[hid]?.[id];
    if (!cur) return;
    db.favorites[hid][id] = JSON.parse(JSON.stringify({ ...cur, ...patch }));
    this.save(db);
  }
  async deleteFavorite(hid: string, id: string) {
    const db = this.load();
    delete db.favorites[hid]?.[id];
    this.save(db);
  }
  watchPrices(hid: string, cb: (p: KnownPrice[]) => void): Unsub {
    let last = '';
    return this.sub(() => {
      const p = this.load().prices[hid] ?? {};
      const s = JSON.stringify(p);
      if (s === last) return;
      last = s;
      cb(Object.values(p));
    });
  }
  async setPrice(hid: string, key: string, p: KnownPrice | null) {
    const db = this.load();
    db.prices[hid] ??= {};
    if (p) db.prices[hid][key] = p; else delete db.prices[hid][key];
    this.save(db);
  }
  async requestOffers(plz: string, terms: string[]) {
    const db = this.load();
    db.offerRequests[plz] = [...new Set([...(db.offerRequests[plz] ?? []), ...terms])];
    this.save(db);
  }
}
