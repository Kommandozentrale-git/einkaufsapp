import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import './style.css';
import type { Backend, Household, ItemDoc, User } from './lib/backend';
import { firebaseConfig } from './lib/config';
import { LocalBackend } from './lib/localBackend';
import { loadOffers, type OffersState } from './lib/offers';
import type { KnownPrice } from './lib/savings';
import { computeSavings, priceKey } from './lib/savings';
import { WelcomeScreen } from './ui/auth';
import { rememberHousehold } from './lib/known';
import { IconList, IconMore, IconPiggy, IconReceipt, IconRoute, IconStar } from './ui/icons';
import { ExpensesTab } from './ui/extras';
import { ListTab, type Variant } from './ui/listTab';
import { FavoritesTab } from './ui/favoritesTab';
import { useFeature } from './ui/bausteine';

const VARIANT: Variant = import.meta.env.VITE_VARIANT === 'v3' ? 'v3' : 'v2';
document.documentElement.dataset.variant = VARIANT;
import { MoreTab } from './ui/moreTab';
import { SaveTab } from './ui/saveTab';
import { TourTab } from './ui/tourTab';

async function createBackend(): Promise<Backend> {
  const params = new URLSearchParams(location.search);
  const emulator = params.get('emulator');
  if (emulator) {
    // Nur für automatische Tests gegen den lokalen Firebase-Emulator
    const { FirebaseBackend } = await import('./lib/firebaseBackend');
    return new FirebaseBackend({ apiKey: 'demo-key', authDomain: 'demo-einkauf.firebaseapp.com', projectId: 'demo-einkauf', appId: 'demo' }, emulator);
  }
  if (firebaseConfig && !params.has('lokal')) {
    const { FirebaseBackend } = await import('./lib/firebaseBackend');
    return new FirebaseBackend(firebaseConfig);
  }
  return new LocalBackend();
}

type Tab = 'liste' | 'favoriten' | 'sparen' | 'tour' | 'ausgaben' | 'mehr';

function readJoinCode(): string {
  const p = new URLSearchParams(location.search).get('beitreten');
  if (p) {
    try { localStorage.setItem('einkaufsapp-join', p); } catch { /* egal */ }
    return p;
  }
  try { return localStorage.getItem('einkaufsapp-join') ?? ''; } catch { return ''; }
}

function App() {
  const [backend, setBackend] = useState<Backend | null>(null);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [hid, setHid] = useState<string | null | undefined>(undefined);
  const [household, setHousehold] = useState<Household | null>(null);
  const [items, setItems] = useState<ItemDoc[]>([]);
  const [prices, setPrices] = useState<KnownPrice[]>([]);
  const [offers, setOffers] = useState<OffersState | null>(null);
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'liste');
  const featFav = useFeature('favoriten');
  const featBonTab = useFeature('bonmonat');
  const featBonRead = useFeature('bon');
  const featSpend = featBonTab && featBonRead;
  const [toastMsg, setToastMsg] = useState<{ msg: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const joinCode = useMemo(readJoinCode, []);
  const welcomeSeen = useRef(false);

  const toast = (msg: string, undo?: () => void) => {
    setToastMsg({ msg, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), undo ? 5000 : 2600);
  };

  useEffect(() => { createBackend().then(setBackend); }, []);
  useEffect(() => (backend ? backend.onAuth(setUser) : undefined), [backend]);
  useEffect(() => {
    if (!backend || !user) { setHid(user === null ? null : undefined); return; }
    setHid(undefined);
    return backend.watchHouseholdId(user.uid, setHid);
  }, [backend, user?.uid]);
  useEffect(() => {
    if (!backend || !hid) { setHousehold(null); setItems([]); setPrices([]); return; }
    try { localStorage.removeItem('einkaufsapp-join'); } catch { /* egal */ }
    const a = backend.watchHousehold(hid, setHousehold);
    const b = backend.watchItems(hid, setItems);
    const c = backend.watchPrices(hid, setPrices);
    return () => { a(); b(); c(); };
  }, [backend, hid]);
  // Haushalt auf diesem Gerät merken, damit man nach Abmelden oder Versionswechsel mit einem Tipp zurückkommt
  useEffect(() => { if (household?.code) rememberHousehold(household.code, household.name); }, [household?.code, household?.name]);
  useEffect(() => { history.replaceState(null, '', `${location.pathname}${location.search}#${tab}`); window.scrollTo(0, 0); }, [tab]);

  // Angebote laden, wenn sich die Orte ändern, und regelmäßig auffrischen
  const placesKey = household ? JSON.stringify(household.places) : '';
  useEffect(() => {
    if (!household) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = () => loadOffers(household.places).then((o) => {
      if (!alive) return;
      // Bei einem Fehlschlag die letzten guten Angebote behalten und bald erneut versuchen
      setOffers((prev) => (o.offers.length || !prev?.offers.length ? o : prev));
      clearTimeout(retry);
      if (o.missing.length || !o.offers.length) retry = setTimeout(load, 20_000);
    });
    load();
    const t = setInterval(load, 15 * 60_000);
    // Handy-Apps schlafen im Hintergrund: beim Zurückkommen und bei Netz gleich auffrischen
    const wake = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', load);
    return () => { alive = false; clearInterval(t); clearTimeout(retry); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', load); };
  }, [placesKey]);

  // Artikel und Orte an den Angebotsabruf melden (nur Suchbegriffe, keine persönlichen Daten)
  const termsKey = items.filter((i) => !i.done).map((i) => priceKey(i.name)).sort().join('|');
  useEffect(() => {
    if (!backend || !household) return;
    const t = setTimeout(() => {
      const terms = [...new Set(items.filter((i) => !i.done).map((i) => i.name.toLowerCase()))];
      for (const p of household.places.filter((x) => x.active)) backend.requestOffers(p.plz, terms);
    }, 3000);
    return () => clearTimeout(t);
  }, [termsKey, placesKey]);

  const knownMap = useMemo(() => new Map(prices.map((p) => [priceKey(p.name), p])), [prices]);
  const savings = useMemo(
    () => (offers && household ? computeSavings(items, offers.offers, knownMap, household.maxStores) : null),
    [items, offers, knownMap, household?.maxStores],
  );
  const allStores = useMemo(() => {
    const s = new Set<string>(household?.selectedStores ?? []);
    for (const st of savings?.stores ?? []) s.add(st);
    return [...s];
  }, [savings, household?.selectedStores]);

  // Startseite bleibt stehen, während nach dem Anmelden der Haushalt geladen wird (sonst gehen Eingaben und Fehlermeldungen verloren)
  if (new URLSearchParams(location.search).has('debug')) console.log('STATE', JSON.stringify({ user, hid, hh: !!household }));
  const showWelcome = !!backend && user !== undefined && (!user || hid === null || (hid === undefined && welcomeSeen.current));
  if (showWelcome) {
    welcomeSeen.current = true;
    return <WelcomeScreen backend={backend} user={user} initialCode={joinCode} />;
  }
  if (!backend || !user || !hid) {
    return <div class="screen center"><div class="spinner" aria-label="Lädt" /></div>;
  }
  welcomeSeen.current = false;
  if (!household) return <div class="screen center"><div class="spinner" aria-label="Lädt" /></div>;

  const openCount = items.filter((i) => !i.done).length;

  return (
    <div class="app">
      <main>
        {tab === 'liste' && <ListTab backend={backend} user={user} household={household} items={items} savings={savings} toast={toast} variant={VARIANT} online={online} goSave={() => setTab('sparen')} offers={offers?.offers ?? []} upcoming={offers?.upcoming ?? []} />}
        {tab === 'favoriten' && featFav && <FavoritesTab backend={backend} user={user} household={household} items={items} offers={offers?.offers ?? []} upcoming={offers?.upcoming ?? []} toast={toast} preferStores={household.selectedStores.length ? household.selectedStores : (savings?.plans[0]?.stores ?? [])} />}
        {tab === 'sparen' && <SaveTab backend={backend} household={household} savings={savings} offers={offers} allStores={allStores} goTour={() => setTab('tour')} toast={toast} uid={user.uid} />}
        {tab === 'tour' && <TourTab backend={backend} household={household} items={items} savings={savings} goSave={() => setTab('sparen')} toast={toast} />}
        {tab === 'ausgaben' && featSpend && <ExpensesTab backend={backend} household={household} toast={toast} uid={user.uid} />}
        {tab === 'mehr' && <MoreTab backend={backend} user={user} household={household} prices={prices} toast={toast} />}
      </main>
      <nav class={`tabbar ${featSpend && featFav ? 'six' : ''}`} aria-label="Bereiche">
        <TabBtn id="liste" cur={tab} set={setTab} label="Liste" badge={openCount}><IconList /></TabBtn>
        {featFav && <TabBtn id="favoriten" cur={tab} set={setTab} label="Favoriten"><IconStar /></TabBtn>}
        <TabBtn id="sparen" cur={tab} set={setTab} label="Sparen"><IconPiggy /></TabBtn>
        <TabBtn id="tour" cur={tab} set={setTab} label="Tour"><IconRoute /></TabBtn>
        {featSpend && <TabBtn id="ausgaben" cur={tab} set={setTab} label="Ausgaben"><IconReceipt /></TabBtn>}
        <TabBtn id="mehr" cur={tab} set={setTab} label="Mehr"><IconMore /></TabBtn>
      </nav>
      {toastMsg && (
        <div class="toast" role="status">
          <span>{toastMsg.msg}</span>
          {toastMsg.undo && <button class="toast-undo" onClick={() => { toastMsg.undo!(); setToastMsg(null); }}>Rückgängig</button>}
        </div>
      )}
    </div>
  );
}

function TabBtn({ id, cur, set, label, badge, children }: { id: Tab; cur: Tab; set: (t: Tab) => void; label: string; badge?: number; children: preact.ComponentChildren }) {
  return (
    <button aria-label={badge ? `${label}, ${badge} offen` : label} class={cur === id ? 'on' : ''} aria-current={cur === id ? 'page' : undefined} onClick={() => set(id)}>
      <span class="ti">{children}{badge ? <span class="tbadge">{badge}</span> : null}</span>
      <span>{label}</span>
    </button>
  );
}

render(<App />, document.getElementById('app')!);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
}
