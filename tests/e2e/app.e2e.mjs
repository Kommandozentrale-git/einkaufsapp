// End-to-End-Test der gebauten App im lokalen Modus (ohne Firebase) mit Test-Angeboten.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const dir = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(dir, '..', 'fixtures');
const shots = process.env.SHOTS;
const PORT = 4179;
const APP_BASE = process.env.APP_BASE ?? '/einkaufsapp/';
const BASE = `http://localhost:${PORT}${APP_BASE}?emulator=127.0.0.1&debug`;
const url = (q = '', hash = '') => BASE + q + hash;

const server = spawn(process.execPath, [path.join(dir, '..', '..', 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(dir, '..', '..'), stdio: 'pipe' });
let serverExited = false;
server.on('exit', () => { serverExited = true; });
await new Promise((r) => setTimeout(r, 800));
for (let i = 0; ; i++) {
  if (serverExited) throw new Error(`Port ${PORT} ist belegt oder der Testserver startet nicht`);
  try { if ((await fetch(`http://localhost:${PORT}${APP_BASE}`)).ok) break; } catch { /* startet noch */ }
  if (i > 60) throw new Error('Server startet nicht');
  await new Promise((r) => setTimeout(r, 250));
}

const browser = await chromium.launch();
let failed = 0;
const results = [];
async function step(name, fn) {
  try { await fn(); results.push(`✓ ${name}`); }
  catch (e) { failed++; try { if (shots) await page.screenshot({ path: path.join(shots, `fehler-${failed}.png`) }); } catch {} results.push(`✗ ${name}\n   ${String(e.message).split('\n').slice(0, 4).join('\n   ')}`); }
}

async function newPhone(device, ctxOpts = {}) {
  const ctx = await browser.newContext({ ...devices[device], locale: 'de-DE', ...ctxOpts });
  ctx.setDefaultTimeout(10000);
  await ctx.route('**/world.openfoodfacts.org/**', (route) => {
    if (route.request().url().includes('/4000000000013.json')) {
      route.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 1, product: { product_name: 'Frische Vollmilch 3,5%', brands: 'Weihenstephan', quantity: '1 l', stores: 'Edeka, Rewe' } }) });
    } else route.fulfill({ status: 404, contentType: 'application/json', body: '{"status":0}' });
  });
  // Gemini über Firebase AI Logic: im Test nachgestellt (echter Aufruf braucht das echte Firebase-Projekt)
  await ctx.route('**/firebasevertexai.googleapis.com/**', (route) => {
    const body = route.request().postData() ?? '';
    const answer = body.includes('Kassenbon')
      ? { chain: 'Lidl', total: 9.2, lines: [{ text: 'Milsani H-Milch 3,5 %', price: 1.09, qty: 1 }, { text: 'Kerrygold Butter', price: 2.29, qty: 1 }, { text: 'Bananen', price: 1.58, qty: 2 }, { text: 'Rinderhackfleisch', price: 3.99, qty: 1 }] }
      : { name: 'Gouda jung', brand: 'Milram', quantity: '400 g' };
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(answer) }] }, finishReason: 'STOP' }] }) });
  });
  await ctx.route('**/einkaufsapp/ocr/*', (route) => {
    const f = path.join(dir, '..', '..', 'public', 'ocr', path.basename(new URL(route.request().url()).pathname));
    if (fs.existsSync(f)) route.fulfill({ path: f, contentType: f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); else route.fulfill({ status: 404, body: '' });
  });
  await ctx.route('**/data/stores/*.json', (route) => route.fulfill({ status: 404, body: '' })); // Geschäfte je Ort: eigene Unit-Tests
  await ctx.route('**/data/offers/*.json', (route) => {
    const f = path.join(fixtures, path.basename(new URL(route.request().url()).pathname));
    const morgen = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    if (fs.existsSync(f)) route.fulfill({ body: fs.readFileSync(f, 'utf8').replaceAll('__MORGEN__', morgen), contentType: 'application/json' }); else route.fulfill({ status: 404, body: '' });
  });
  return ctx;
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
const errors = [];
const VARIANT = process.env.VARIANT ?? 'v2';
const itemName = (p, n) => p.locator('.item-name').filter({ hasText: new RegExp('^' + n + '$') }).first();
const row = (p, n) => p.getByTestId('item').filter({ has: p.locator('.item-name', { hasText: new RegExp('^' + n + '$') }) }).first();
const qtyOf = async (p, n) => {
  const t = (await row(p, n).getByTestId('qty').innerText()).trim();
  return t === '' ? '1' : t.split(' ')[0];
};
const waitQty = async (p, n, v) => { for (let i = 0; i < 50; i++) { if ((await qtyOf(p, n)) === v) return; await p.waitForTimeout(100); } throw new Error(`${n}: Menge ${await qtyOf(p, n)} statt ${v}`); };
async function withEditor(p, n, fn) {
  if (VARIANT === 'v3') {
    await p.getByRole('button', { name: `${n} bearbeiten` }).click();
    const sheet = p.getByRole('dialog');
    await fn(sheet);
    await sheet.getByRole('button', { name: 'Fertig' }).click();
    await sheet.waitFor({ state: 'detached' });
  } else await fn(row(p, n));
}
async function showDone(p) {
  const t = p.getByRole('button', { name: /^(Im Wagen|Zuletzt gekauft)/ });
  if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
}
async function removeItem(p, n) {
  if (VARIANT === 'v3') { await p.getByRole('button', { name: `${n} bearbeiten` }).click(); await p.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click(); }
  else await p.getByRole('button', { name: `${n} löschen` }).click();
}
const logs = [];

const ctx = await newPhone('iPhone 13');
const page = await ctx.newPage();
page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message, e.stack?.slice(0, 400)); });
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); logs.push('UWE ' + m.text().slice(0, 200)); });

await step('Startseite: Name und Haushalt, keine E-Mail', async () => {
  await page.goto(url());
  await page.getByRole('heading', { name: 'Einkauf' }).waitFor();
  assert.equal(await page.locator('input[type=email], input[type=password]').count(), 0);
  await shot(page, '01-start');
});

await step('Ohne Namen kommt ein Hinweis', async () => {
  await page.getByRole('button', { name: 'Haushalt anlegen' }).click();
  await page.getByRole('alert').filter({ hasText: 'Namen' }).waitFor();
});

await step('Haushalt anlegen', async () => {
  await page.getByLabel('Dein Name').fill('Uwe');
  await page.getByRole('button', { name: 'Haushalt anlegen' }).click();
  // Der Emulator übersetzt die Regeln beim ersten Zugriff, das kann dauern
  try { await page.getByRole('heading', { name: 'Einkaufsliste' }).waitFor({ timeout: 40000 }); }
  catch (e) {
    for (const c of ['users', 'households', 'invites']) {
      const r = await fetch(`http://127.0.0.1:8080/v1/projects/demo-einkauf/databases/(default)/documents/${c}`, { headers: { Authorization: 'Bearer owner' } });
      console.log('EMU', c, (await r.text()).replace(/\s+/g, ' ').slice(0, 600));
    }
    throw e;
  }
});

await step('Leere Liste mit Hinweis', async () => {
  await page.getByText('Die Liste ist leer.').waitFor();
  await shot(page, '03-leer');
});

await step('Mehrere Artikel per Satz mit Mengen', async () => {
  await page.getByLabel('Artikel hinzufügen').fill('2 Liter Milch, ein Pack Kaffee, 500 g Hackfleisch und Butter und Klopapier');
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await page.getByTestId('item').nth(4).waitFor();
  const names = await page.locator('.item-name').allInnerTexts();
  // nach Warengruppen sortiert: Milch & Käse, Fleisch, Kaffee, Haushalt
  assert.deepEqual(names, ['Milch', 'Butter', 'Hackfleisch', 'Kaffee', 'Klopapier']);
  assert.deepEqual([await qtyOf(page, 'Milch'), await qtyOf(page, 'Kaffee'), await qtyOf(page, 'Hackfleisch'), await qtyOf(page, 'Butter')], ['2', '1', '500', '1']);
  await page.getByRole('heading', { name: /Milch & Käse/ }).waitFor();
});

await step('Angebots-Hinweis an Artikeln', async () => {
  const sel = VARIANT === 'v3' ? '.tile-price' : '.badge';
  await page.locator(sel).first().waitFor();
  assert.match(await row(page, 'Kaffee').locator(sel).innerText(), VARIANT === 'v3' ? /4,99/ : /Kaufland Haßfurt · 4,99/);
  if (VARIANT === 'v2') assert.match(await row(page, 'Butter').locator(sel).innerText(), /nur mit Lidl Plus/);
  else assert.ok(await row(page, 'Butter').locator('.tile-price.coupon').count());
  await page.getByTestId('summary').waitFor();
  await shot(page, '04-liste');
});

await step('Lieber warten: Butter wird morgen günstiger, späteres Angebot zählt noch nicht', async () => {
  await row(page, 'Butter').getByTestId('soon').filter({ hasText: 'morgen' }).waitFor();
  const t = await row(page, 'Butter').getByTestId('soon').getAttribute('title') ?? await row(page, 'Butter').getByTestId('soon').innerText();
  assert.match(t, VARIANT === 'v3' ? /morgen/ : /Netto .*1,29.*0,50/);
  assert.equal(await row(page, 'Milch').getByTestId('soon').count(), 0);
  // Oben auf dem Zettel aufklappbar: was bald ins Angebot kommt
  const sc = page.getByTestId('soon-card');
  await sc.getByRole('button', { name: /Bald im Angebot/ }).click();
  await sc.getByText(/Butter.*ab morgen/).waitFor();
  await sc.getByRole('button', { name: /Bald im Angebot/ }).click();
  await page.waitForTimeout(200);
  await shot(page, '12-lieber-warten');
});

await step('Menge mit Plus und Minus ändern', async () => {
  await withEditor(page, 'Milch', async (ed) => { await ed.getByRole('button', { name: 'mehr' }).click(); });
  await waitQty(page, 'Milch', '2,5');
  await withEditor(page, 'Milch', async (ed) => {
    await ed.getByRole('button', { name: 'weniger' }).click();
    await ed.getByRole('button', { name: 'weniger' }).click();
  });
  await waitQty(page, 'Milch', '1,5');
  await withEditor(page, 'Milch', async (ed) => { await ed.getByRole('button', { name: 'mehr' }).click(); });
  await waitQty(page, 'Milch', '2');
});

await step('Gleicher Artikel wird zusammengeführt', async () => {
  await page.getByLabel('Artikel hinzufügen').fill('1 Liter Milch');
  await page.keyboard.press('Enter');
  await waitQty(page, 'Milch', '3');
  assert.equal(await page.getByTestId('item').count(), 5);
});

await step('Einheit umstellen', async () => {
  await withEditor(page, 'Klopapier', async (ed) => { await ed.getByLabel('Einheit').selectOption('Rolle'); });
  await page.waitForTimeout(300);
  if (VARIANT === 'v2') assert.equal(await row(page, 'Klopapier').getByLabel('Einheit').inputValue(), 'Rolle');
  else assert.match(await row(page, 'Klopapier').getByTestId('qty').innerText(), /Rolle/);
  await withEditor(page, 'Klopapier', async (ed) => { await ed.getByLabel('Einheit').selectOption('Pck'); });
});

await step('Name ändern', async () => {
  if (VARIANT === 'v3') {
    await withEditor(page, 'Klopapier', async (ed) => { await ed.getByLabel('Name ändern').fill('Toilettenpapier'); });
  } else {
    await page.getByRole('button', { name: 'Klopapier', exact: true }).click();
    await page.getByLabel('Name ändern').fill('Toilettenpapier');
    await page.keyboard.press('Enter');
  }
  await itemName(page, 'Toilettenpapier').waitFor();
});

await step('Löschen und Rückgängig', async () => {
  await removeItem(page, 'Butter');
  await itemName(page, 'Butter').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await itemName(page, 'Butter').waitFor();
});

await step('Vorschläge beim Tippen und Oft-gekauft-Leiste', async () => {
  await page.getByLabel('Artikel hinzufügen').fill('Zahnp');
  await page.getByRole('option', { name: 'Zahnpasta' }).click();
  assert.equal(await page.getByLabel('Artikel hinzufügen').inputValue(), 'Zahnpasta');
  await page.getByLabel('Artikel hinzufügen').fill('');
  // Bereits auf der Liste stehende Artikel werden nicht angeboten
  assert.equal(await page.getByRole('button', { name: 'Milch hinzufügen' }).count(), 0);
  await page.getByRole('button', { name: 'Eier hinzufügen' }).click();
  await itemName(page, 'Eier').waitFor();
  await removeItem(page, 'Eier');
  await itemName(page, 'Eier').waitFor({ state: 'detached' });
});

await step('Sparen: bester Vorschlag mit Kosten und Ersparnis', async () => {
  await page.getByRole('button', { name: /^Sparen/ }).click();
  const best = page.getByTestId('best-plan');
  await best.waitFor();
  const t = await best.innerText();
  // Milch 3 l: Lidl 3x0,89=2,67 ; Kaffee Kaufland 4,99 ; Hack Kaufland 3,99 ; Butter Lidl 1,79
  assert.match(t, /Lidl Haßfurt \+ Kaufland Haßfurt|Kaufland Haßfurt \+ Lidl Haßfurt/);
  assert.match(t, /13,44/);
  await page.getByText('Hier spart ihr am meisten').waitFor();
  await page.getByText('Ohne Preis (1)').waitFor();
  await shot(page, '05-sparen');
});

await step('Eigenen Preis eintragen', async () => {
  await page.getByLabel('Preis für Toilettenpapier').fill('3,49');
  await page.getByRole('button', { name: 'OK' }).click();
  await page.getByText('Ohne Preis').waitFor({ state: 'detached' });
  assert.match(await page.getByTestId('best-plan').innerText(), /16,93/);
});

await step('Max. 1 Geschäft', async () => {
  await page.getByRole('button', { name: 'max. 1 Geschäft' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="best-plan"] h2')?.textContent?.includes('+'));
  await page.getByRole('button', { name: 'max. 2 Geschäfte' }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="best-plan"] h2')?.textContent?.includes('+'));
});

await step('Geschäfte wählen führt zur Tour', async () => {
  await page.getByRole('button', { name: 'Diese Geschäfte wählen' }).click();
  await page.getByRole('heading', { name: 'Einkaufstour' }).waitFor();
  assert.equal(await page.getByTestId('stop').count(), 2);
  const kaufland = await page.getByTestId('stop').filter({ hasText: 'Kaufland' }).innerText();
  assert.match(kaufland, /Kaffee/);
  assert.match(kaufland, /Hackfleisch/);
  const anywhere = await page.getByTestId('stop-anywhere').innerText();
  assert.match(anywhere, /Toilettenpapier/);
  const href = await page.getByTestId('stop').first().getByRole('link', { name: 'Route' }).getAttribute('href');
  assert.match(href, /^https:\/\/maps\.apple\.com\/\?q=/);
  await shot(page, '06-tour');
});

await step('Liste, Tour und Sparen zeigen dieselbe Summe', async () => {
  await page.getByRole('button', { name: /^Tour/ }).click();
  const tourHead = await page.locator('.topbar').innerText();
  const m = tourHead.match(/ca\.\s*([\d.,]+)/);
  assert.ok(m, 'Tour-Summe fehlt: ' + tourHead);
  await page.getByRole('button', { name: /^Liste/ }).click();
  const sum = await page.getByTestId('summary').innerText();
  assert.ok(sum.includes(m[1]), `Liste ${sum} vs Tour ${m[1]}`);
  await page.getByRole('button', { name: /^Tour/ }).click();
});

await step('In der Tour abhaken', async () => {
  await page.getByRole('button', { name: 'Kaffee abhaken' }).click();
  await page.getByRole('button', { name: 'Kaffee abhaken' }).waitFor({ state: 'detached' });
  await page.getByText('1 erledigt').waitFor();
});

await step('Neuen Ort hinzufügen (Angebote folgen)', async () => {
  await page.getByRole('button', { name: /^Mehr/ }).click();
  await page.getByRole('heading', { name: 'Orte' }).waitFor();
  await page.getByLabel('Postleitzahl').fill('97080');
  await page.getByLabel('Ortsname').fill('Würzburg');
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await page.getByText('Würzburg', { exact: false }).first().waitFor();
  await page.getByRole('button', { name: /^Sparen/ }).click();
  await page.getByText('Angebote für Würzburg werden vorbereitet').waitFor();
  await page.getByRole('button', { name: /^Mehr/ }).click();
  await page.getByRole('button', { name: 'Würzburg entfernen' }).click();
});

const openPicker = async (p, n) => {
  if (VARIANT === 'v3') { await p.getByRole('button', { name: `${n} bearbeiten` }).click(); await p.getByRole('button', { name: /Produkt & Geschäft wählen/ }).click(); }
  else await p.getByRole('button', { name: `Produkt für ${n} wählen` }).click();
  return p.getByRole('dialog', { name: `Produkt für ${n} wählen` });
};
const noteOf = (p, n) => row(p, n).locator(VARIANT === 'v3' ? '.tile-note' : '.item-note');

await step('Produkt wählen: genaues Angebot und Geschäft festlegen', async () => {
  await page.getByRole('button', { name: /^Liste/ }).click();
  await page.getByLabel('Artikel hinzufügen').fill('Kaffee');
  await page.keyboard.press('Enter');
  await itemName(page, 'Kaffee').waitFor();
  const dlg = await openPicker(page, 'Kaffee');
  await dlg.getByRole('button', { name: /Dallmayr Prodomo Kaffee/ }).waitFor();
  await dlg.getByRole('button', { name: /Jacobs Krönung/ }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, '08-produkt-waehlen');
  await dlg.getByRole('button', { name: /Dallmayr Prodomo Kaffee/ }).click();
  // Genaues Angebot ansehen, dann übernehmen
  const det = page.getByRole('dialog', { name: /Angebot Dallmayr Prodomo Kaffee/ });
  await det.getByText('Edeka Hofheim i. UFr.').first().waitFor();
  await det.getByText('7,99 €').waitFor();
  await page.waitForTimeout(400);
  await shot(page, '08b-angebot-genau');
  await det.getByRole('button', { name: 'Dieses Angebot nehmen' }).click();
  await dlg.waitFor({ state: 'detached' });
  await noteOf(page, 'Kaffee').filter({ hasText: 'Dallmayr' }).waitFor();
  await row(page, 'Kaffee').filter({ hasText: '5,49' }).waitFor();
});

await step('App merkt sich die Wahl beim nächsten Mal', async () => {
  await removeItem(page, 'Kaffee');
  await itemName(page, 'Kaffee').waitFor({ state: 'detached' });
  await page.getByLabel('Artikel hinzufügen').fill('Kaffee');
  await page.keyboard.press('Enter');
  await noteOf(page, 'Kaffee').filter({ hasText: 'Dallmayr' }).waitFor();
  const dlg = await openPicker(page, 'Kaffee');
  await dlg.getByLabel('Sorte oder Marke').fill('gemahlen');
  await dlg.getByRole('button', { name: 'Automatisch' }).click();
  await noteOf(page, 'Kaffee').filter({ hasText: 'gemahlen' }).waitFor();
  assert.ok(!(await noteOf(page, 'Kaffee').innerText()).includes('Dallmayr'));
});

await step('Favorit per Strichcode-Foto: Produkt erkannt, Angebot und Läden', async () => {
  await page.getByRole('button', { name: /^Favoriten/ }).click();
  await page.getByText('Noch keine Favoriten.').waitFor();
  await page.getByTestId('fav-photo').setInputFiles(path.join(fixtures, 'strichcode.jpg'));
  const draft = page.getByRole('dialog', { name: 'Neuer Favorit' });
  await draft.getByText('Erkannt').waitFor({ timeout: 20000 });
  assert.equal(await draft.getByLabel('Name des Produkts').inputValue(), 'Frische Vollmilch 3,5%');
  await draft.getByRole('button', { name: 'Als Favorit speichern' }).click();
  const fav = page.getByTestId('favorite').filter({ hasText: 'Frische Vollmilch' });
  await fav.getByText('Im Angebot: Edeka Hofheim i. UFr. · 0,99 €').waitFor();
  await fav.getByText('deutschlandweit z. B. bei: Edeka, Rewe').waitFor();
  // Marke: nachfragen, danach nur noch diese Marke
  await fav.getByTestId('brand-ask').getByText('Nur Weihenstephan?').waitFor();
  await fav.getByRole('button', { name: 'Nur Weihenstephan', exact: true }).click();
  await fav.getByRole('button', { name: 'Nur Weihenstephan, ändern' }).waitFor();
  await fav.getByText('Im Angebot: Edeka Hofheim i. UFr. · 0,99 €').waitFor();
  await fav.getByRole('button', { name: 'Nur Weihenstephan, ändern' }).click();
  await fav.getByRole('button', { name: 'Auch andere Marken, ändern' }).waitFor();
  await shot(page, '10-favoriten');
  await fav.getByRole('button', { name: 'Auf die Liste' }).click();
  await fav.getByRole('button', { name: 'Steht auf der Liste' }).waitFor();
  await page.getByRole('button', { name: /^Liste/ }).click();
  await itemName(page, 'Vollmilch').waitFor();
  await noteOf(page, 'Vollmilch').filter({ hasText: 'Weihenstephan' }).waitFor();
});

await step('Foto ohne Strichcode: Name eintippen, eigenes Foto bleibt', async () => {
  await page.getByRole('button', { name: /^Favoriten/ }).click();
  await page.getByTestId('fav-photo').setInputFiles(path.join(fixtures, 'ohne-code.jpg'));
  const draft = page.getByRole('dialog', { name: 'Neuer Favorit' });
  await draft.getByText('Kein Strichcode gefunden').waitFor({ timeout: 20000 });
  await draft.getByRole('button', { name: 'Strichcode fotografieren' }).waitFor();
  // Ohne Namen: Knopf erklärt sich statt ausgegraut zu sein
  await draft.getByRole('button', { name: 'Als Favorit speichern' }).click();
  await page.getByText('Bitte erst den Namen eintragen').waitFor();
  await draft.getByLabel('Name des Produkts').fill('Gouda vom Markt');
  await draft.getByRole('button', { name: 'Als Favorit speichern' }).click();
  const fav = page.getByTestId('favorite').filter({ hasText: 'Gouda vom Markt' });
  await fav.locator('img.fav-img').waitFor();
  await fav.getByText('Gerade in keinem Prospekt').waitFor();
  await page.getByLabel('Favorit eintippen').fill('Butter');
  await page.getByRole('button', { name: 'Favorit speichern' }).click();
  await page.getByTestId('favorite').filter({ hasText: 'Butter' }).getByTestId('fav-offer').waitFor();
  await page.getByTestId('fav-overview').getByText(/jetzt im Angebot/).waitFor();
  // Antippen zeigt euer Produkt neben dem Prospekt-Angebot
  await page.getByTestId('favorite').filter({ hasText: 'Butter' }).getByTestId('fav-offer-open').click();
  const cmp = page.getByRole('dialog', { name: 'Produkt vergleichen' });
  await cmp.getByText('Im Prospekt').waitFor();
  await cmp.getByRole('button', { name: 'Schließen' }).click();
  // Beim Anlegen wählen, wohin es kommt: nur Einkaufsliste
  await page.getByRole('button', { name: '🛒 Einkaufsliste' }).click();
  await page.getByLabel('Favorit eintippen').fill('Senf');
  await page.getByRole('button', { name: 'Auf die Einkaufsliste' }).waitFor();
  await page.keyboard.press('Enter');
  await page.getByText('Senf auf die Einkaufsliste gesetzt').waitFor();
  assert.equal(await page.getByTestId('favorite').filter({ hasText: /^Senf/ }).count(), 0);
  await page.getByRole('button', { name: '⭐ Favoriten' }).click();
  await page.getByRole('button', { name: /^Liste/ }).click();
  await page.getByTestId('item').filter({ hasText: 'Senf' }).first().waitFor();
  await page.getByRole('button', { name: /^Favoriten/ }).click();
});

await step('Kassenbon (Versuch): Artikel und Preise erkannt, prüfen, übernehmen', async () => {
  // Eigener Reiter „Ausgaben“ unten in der Leiste
  await page.getByRole('button', { name: /^Ausgaben/ }).click();
  await page.getByRole('heading', { name: 'Ausgaben', exact: true }).waitFor();
  await page.getByTestId('receipt-photo').setInputFiles(path.join(fixtures, 'kassenbon.jpg'));
  const box = page.getByRole('group', { name: 'Erkannte Artikel' });
  await box.waitFor({ timeout: 90000 });
  const names = await box.getByLabel('Artikelname').evaluateAll((els) => els.map((e) => e.value));
  console.log('BON roh:', JSON.stringify(await box.locator('pre.rawtext').textContent()));
  console.log('BON erkannt:', JSON.stringify(names), 'Geschäft:', await box.getByLabel('Geschäft').inputValue());
  assert.equal(await box.getByLabel('Geschäft').inputValue(), 'Lidl');
  assert.ok(names.length >= 4, `nur ${names.length} Artikel erkannt`);
  assert.ok(names.some((n) => /butter/i.test(n)), 'Butter fehlt');
  // Warengruppe je Zeile, berichtigbar
  assert.equal(await box.getByLabel(/^Warengruppe .*Butter/i).first().inputValue(), 'milch');
  await shot(page, '11-kassenbon');
  await box.getByRole('button', { name: /übernehmen/i }).click();
  await page.getByText(/Preise von Lidl übernommen, \d+ neu bei den Favoriten/).waitFor();
  await page.getByRole('button', { name: /^Mehr/ }).click();
  await page.getByText('Kerrygold Butter').first().waitFor();
  // Bon-Artikel landen mit bezahltem Preis in den Favoriten
  await page.getByRole('button', { name: /^Favoriten/ }).click();
  await page.getByTestId('favorite').filter({ hasText: 'Kerrygold Butter' }).getByTestId('fav-paid').getByText(/Zuletzt bezahlt: .* bei Lidl/).waitFor();
  // Monatsübersicht aus dem Bon: gesamt und je Warengruppe, Zuordnung berichtigen
  await page.getByRole('button', { name: /^Ausgaben/ }).click();
  const month = page.getByTestId('bon-month');
  await month.getByText(/1 Bon/).first().waitFor();
  const cats = await month.getByTestId('bon-cat').allInnerTexts();
  console.log('BON Warengruppen:', JSON.stringify(cats));
  assert.ok(cats.some((c) => /Milch & Käse/.test(c)), 'Milch & Käse fehlt');
  await month.getByTestId('bon-cat').filter({ hasText: 'Milch & Käse' }).click();
  await month.getByLabel(/Warengruppe von .*Butter ändern/i).selectOption('kuehl');
  await month.getByTestId('bon-cat').filter({ hasText: 'Kühlregal' }).waitFor();
  await shot(page, '11-bon-monat');
  // Einzelnen Bon ansehen: Zeilen, Preise, Foto (nur auf diesem Handy)
  await month.getByTestId('bon-open').first().click();
  const bonSheet = page.getByRole('dialog', { name: 'Bon von Lidl' });
  await bonSheet.getByRole('img', { name: 'Foto vom Kassenbon' }).waitFor();
  await bonSheet.getByText(/Kerrygold Butter/).waitFor();
  await shot(page, '11-bon-einzeln');
  await bonSheet.getByRole('button', { name: 'Schließen' }).click();
});

await step('KI-Baustein (Gemini): Bon und Produkt ohne Strichcode erkannt', async () => {
  await page.getByRole('button', { name: /^Mehr/ }).click();
  await page.getByRole('checkbox', { name: 'KI-Erkennung mit Gemini' }).check();
  await page.getByRole('button', { name: /^Ausgaben/ }).click();
  await page.getByTestId('receipt-photo').setInputFiles(path.join(fixtures, 'kassenbon.jpg'));
  const box = page.getByRole('group', { name: 'Erkannte Artikel' });
  await box.getByText(/Gelesen von Gemini/).waitFor({ timeout: 20000 });
  assert.deepEqual(await box.getByLabel('Artikelname').evaluateAll((els) => els.map((e) => e.value)), ['Milsani H-Milch 3,5 %', 'Kerrygold Butter', 'Bananen', 'Rinderhackfleisch']);
  await box.getByRole('button', { name: 'Verwerfen' }).click();
  await page.getByRole('button', { name: /^Favoriten/ }).click();
  await page.getByTestId('fav-photo').setInputFiles(path.join(fixtures, 'ohne-code.jpg'));
  const draft = page.getByRole('dialog', { name: 'Neuer Favorit' });
  await draft.getByText('Von der KI erkannt').waitFor({ timeout: 20000 });
  assert.equal(await draft.getByLabel('Name des Produkts').inputValue(), 'Gouda jung');
  await draft.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByRole('button', { name: /^Mehr/ }).click();
  await page.getByRole('checkbox', { name: 'KI-Erkennung mit Gemini' }).uncheck();
});

await step('Bausteine: Favoriten aus- und wieder einschalten', async () => {
  await page.getByRole('button', { name: /^Mehr/ }).click();
  await page.getByRole('checkbox', { name: 'Favoriten mit Strichcode-Foto' }).uncheck();
  await page.getByRole('button', { name: /^Favoriten/ }).waitFor({ state: 'detached' });
  await page.getByRole('checkbox', { name: 'Favoriten mit Strichcode-Foto' }).check();
  await page.getByRole('button', { name: /^Favoriten/ }).waitFor();
});

await step('Sortenvorschlag: Toast, Wasser mit Marke, Eier als ganze Packung', async () => {
  await page.getByRole('button', { name: /^Liste/ }).click();
  await page.getByLabel('Artikel hinzufügen').fill('Toast');
  await page.keyboard.press('Enter');
  const bar = page.getByTestId('suggest');
  await bar.getByText('Toast: welche Sorte?').waitFor();
  await bar.getByRole('button', { name: 'Sandwichtoast' }).click();
  await noteOf(page, 'Toast').filter({ hasText: 'Sandwichtoast' }).waitFor();
  await bar.getByRole('button', { name: 'Vollkorntoast' }).click();
  await noteOf(page, 'Toast').filter({ hasText: /^Vollkorntoast$/ }).waitFor();
  await page.getByLabel('Artikel hinzufügen').fill('Wasser');
  await page.keyboard.press('Enter');
  await bar.getByText('Wasser: welche Sorte?').waitFor();
  await bar.getByRole('button', { name: 'medium' }).click();
  await bar.getByRole('button', { name: 'Gerolsteiner' }).click();
  await noteOf(page, 'Wasser').filter({ hasText: 'medium, Gerolsteiner' }).waitFor();
  await bar.getByRole('button', { name: /1 Kasten/ }).click();
  await bar.getByRole('button', { name: /1 Kasten/, pressed: true }).waitFor();
  await page.waitForTimeout(300);
  await shot(page, '09-sorten');
  await bar.getByRole('button', { name: 'Vorschlag schließen' }).click();
  await bar.waitFor({ state: 'detached' });
  await page.getByLabel('Artikel hinzufügen').fill('Eier');
  await page.keyboard.press('Enter');
  await waitQty(page, 'Eier', '10');
  // gemerkt: nächstes Mal kommt die Sorte gleich mit
  await removeItem(page, 'Toast');
  await itemName(page, 'Toast').waitFor({ state: 'detached' });
  await page.getByLabel('Artikel hinzufügen').fill('Toast');
  await page.keyboard.press('Enter');
  await noteOf(page, 'Toast').filter({ hasText: 'Vollkorntoast' }).waitFor();
  await page.waitForTimeout(300);
  if (await page.getByTestId('suggest').count()) throw new Error('Vorschlag offen: ' + await page.getByTestId('suggest').innerText());
  // auch beim Produkt wählen
  const dlg = await openPicker(page, 'Toast');
  await dlg.getByRole('button', { name: 'Buttertoast' }).click();
  assert.equal(await dlg.getByLabel('Sorte oder Marke').inputValue(), 'Buttertoast');
  await dlg.getByRole('button', { name: 'Fertig' }).click();
  await noteOf(page, 'Toast').filter({ hasText: 'Buttertoast' }).waitFor();
  for (const n of ['Toast', 'Wasser', 'Eier']) { await removeItem(page, n); await itemName(page, n).waitFor({ state: 'detached' }); }
});

await step('Abgehakter Artikel ohne bekannten Preis: Sparen öffnet trotzdem', async () => {
  await page.getByRole('button', { name: /^Liste/ }).click();
  await page.getByLabel('Artikel hinzufügen').fill('Zahnstocher');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Zahnstocher abhaken' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /^Sparen/ }).click();
  await page.getByRole('heading', { name: 'Sparen' }).waitFor();
  await page.getByRole('button', { name: /^Liste/ }).click();
});

await step('Sprache bleibt stumm: Ausweg über Tastatur-Diktat, wird gemerkt', async () => {
  // Spracherkennung nachstellen, die wie auf dem iPhone startet, aber nichts liefert
  await page.evaluate(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => this.onend?.(), 300); } stop() { this.onend?.(); } abort() {} };
  });
  await page.getByRole('button', { name: 'Per Sprache hinzufügen' }).click();
  await page.getByText('🎤 Bitte über die Tastatur sprechen').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Artikel hinzufügen');
  await page.keyboard.type('zwei Liter Milch und zehn Eier');
  await page.locator('.dictate .chip').filter({ hasText: '10 Stk Eier' }).waitFor();
  await page.waitForTimeout(200);
  await shot(page, '10-diktat');
  await page.keyboard.press('Enter');
  await waitQty(page, 'Eier', '10');
  assert.equal(await page.locator('.dictate').count(), 0);
  // Ein Aussetzer sperrt das App-Mikrofon nicht: zweiter Versuch geht wieder über die Spracherkennung
  await page.getByRole('button', { name: 'Per Sprache hinzufügen' }).click();
  await page.getByText('🎤 Bitte über die Tastatur sprechen').waitFor();
  await page.getByRole('button', { name: 'Hinweis schließen' }).click();
  // nach zwei stummen Versuchen gleich die Tastatur, mit Knopf zurück zum App-Mikrofon
  await page.getByRole('button', { name: 'Per Sprache hinzufügen' }).click();
  await page.getByText('🎤 Jetzt sprechen').waitFor();
  await page.evaluate(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => { this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'drei Zitronen' }], { isFinal: true })] }); setTimeout(() => this.onend?.(), 50); }, 200); } stop() { this.onend?.(); } abort() {} };
  });
  await page.getByTestId('try-mic').click();
  await waitQty(page, 'Zitronen', '3');
  assert.equal(await page.evaluate(() => localStorage.getItem('einkaufsapp-sprache-tastatur')), null, 'Erfolg setzt das Mikrofon der App wieder frei');
  await removeItem(page, 'Zitronen');
  await removeItem(page, 'Eier');
  await page.evaluate(() => localStorage.removeItem('einkaufsapp-sprache-tastatur'));
  // Mikrofon gesperrt: App sagt, wie man es freigibt
  await page.evaluate(() => { window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => { this.onerror?.({ error: 'not-allowed' }); this.onend?.(); }, 200); } stop() {} abort() {} }; });
  await page.getByRole('button', { name: 'Per Sprache hinzufügen' }).click();
  await page.getByText('🎤 Mikrofon ist nicht freigegeben').waitFor();
  await page.getByTestId('mic-help').getByText('Mikrofon').first().waitFor();
  await shot(page, '11-mikrofon-freigeben');
  await page.getByRole('button', { name: 'Hinweis schließen' }).click();
  assert.equal(await page.evaluate(() => localStorage.getItem('einkaufsapp-sprache-tastatur')), null);
});

await step('Einkaufsmodus: groß abhaken, Wagen zählt mit, Reihenfolge des Ladens wird gelernt', async () => {
  await page.getByRole('button', { name: /^Liste/ }).click();
  await page.getByTestId('shop-start').click();
  const shop = page.getByRole('dialog', { name: 'Einkaufen' });
  const names = await shop.getByTestId('shop-item').locator('strong').allInnerTexts();
  assert.ok(names.length >= 3, 'zu wenige Artikel: ' + names.join(','));
  console.log('EINKAUFEN Stopps:', JSON.stringify(await shop.locator('.shop-stop-head h3').allInnerTexts()));
  // Nach Geschäften aufgeteilt: Reihenfolge wird je Geschäft gelernt, also in einem Abschnitt mit mehreren Artikeln prüfen
  const sections = shop.locator('.shop-stop');
  let sec = null;
  let a = '', b = '';
  for (let i = 0; i < await sections.count() && !sec; i++) {
    const its = sections.nth(i).getByTestId('shop-item');
    const cats = await its.evaluateAll((els) => els.map((e) => e.dataset.cat));
    const last = cats.findLastIndex((c) => c !== cats[0]);
    if (last > 0) { sec = sections.nth(i); b = await its.nth(0).locator('strong').innerText(); a = await its.nth(last).locator('strong').innerText(); }
  }
  assert.ok(sec, 'kein Geschäft mit Artikeln aus verschiedenen Warengruppen');
  const head = await sec.locator('.shop-stop-head h3').innerText();
  assert.ok(await shop.locator('.shop-stop-head a').count() >= 1, 'Weg-Knopf fehlt');
  await sec.getByRole('button', { name: `${a} in den Wagen` }).click();
  await shop.getByText(`1 von ${names.length} im Wagen`).waitFor();
  await sec.getByRole('button', { name: `${b} in den Wagen` }).click();
  await shop.getByText(`2 von ${names.length} im Wagen`).waitFor();
  await page.waitForTimeout(200);
  await shot(page, '13-einkaufsmodus');
  await shop.getByRole('button', { name: `${a} zurück auf die Liste` }).first().click();
  await shop.getByRole('button', { name: `${b} zurück auf die Liste` }).first().click();
  await shop.getByText(`0 von ${names.length} im Wagen`).waitFor();
  await shop.getByRole('button', { name: 'Einkauf beenden' }).click();
  await shop.waitFor({ state: 'detached' });
  await page.waitForTimeout(500);
  await page.getByTestId('shop-start').click();
  const first = await shop.locator('.shop-stop').filter({ has: page.locator('h3', { hasText: head }) }).getByTestId('shop-item').first().locator('strong').innerText();
  assert.equal(first, a, 'gelernte Reihenfolge: zuerst ' + a + ', war ' + first);
  await shop.getByRole('button', { name: 'Einkauf beenden' }).click();
});

let code = '';
await step('Bausteine: Rezept → Zutaten, Monatsübersicht, Kundenkarte', async () => {
  await page.getByRole('button', { name: /^Liste/ }).click();
  await page.getByLabel('Artikel hinzufügen').fill('Lasagne für 6');
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Zutaten für Lasagne' });
  await sheet.getByTestId('persons').filter({ hasText: '6' }).waitFor();
  await sheet.getByLabel('Zwiebeln').uncheck();
  await page.waitForTimeout(400);
  await shot(page, '14-rezept');
  await sheet.getByRole('button', { name: /Zutaten auf die Liste/ }).click();
  await itemName(page, 'Lasagneplatten').waitFor();
  assert.equal(await itemName(page, 'Zwiebeln').count(), 0, 'abgewählte Zutat kam trotzdem auf die Liste');
  // Abhaken zählt in die Monatsübersicht
  if (VARIANT === 'v3') await page.getByRole('button', { name: 'Lasagneplatten abhaken' }).click();
  else await row(page, 'Lasagneplatten').getByRole('button', { name: 'Lasagneplatten abhaken' }).click();
  await page.getByRole('button', { name: /^Ausgaben/ }).click();
  await page.getByTestId('budget').getByText(/\d+ Artikel abgehakt/).waitFor();
  await page.getByTestId('budget').getByRole('button', { name: 'Budget festlegen' }).click();
  await page.getByLabel('Monatsbudget in Euro').fill('400');
  await page.getByTestId('budget').getByRole('button', { name: 'OK' }).click();
  await page.getByTestId('budget').getByText(/von 400,00/).waitFor();
  // Kundenkarte anlegen und anzeigen
  await page.getByRole('button', { name: /^Mehr/ }).click();
  await page.getByTestId('cards').getByRole('button', { name: '+ Karte hinzufügen' }).click();
  const add = page.getByRole('dialog', { name: 'Kundenkarte hinzufügen' });
  await add.getByRole('button', { name: 'Payback', exact: true }).click();
  await add.getByLabel('Kartennummer').fill('4006381333931');
  await add.getByRole('button', { name: 'Speichern' }).click();
  await add.waitFor({ state: 'detached', timeout: 20000 });
  await page.getByTestId('cards').getByRole('button', { name: 'Payback' }).click();
  const card = page.getByRole('dialog', { name: 'Karte Payback' });
  await card.locator('svg').first().waitFor();
  await page.waitForTimeout(400);
  await shot(page, '15-kundenkarte');
  await card.getByRole('button', { name: 'Schließen' }).click();
  await page.getByRole('button', { name: /^Liste/ }).click();
});

await step('Haushaltscode in den Einstellungen', async () => {
  await page.getByRole('button', { name: /^Mehr/ }).click();
  code = (await page.getByTestId('household-code').innerText()).trim();
  assert.match(code, /^[A-Z0-9]{8}$/);
  await shot(page, '07-einstellungen');
});

await step('Liste wird live auf zweitem Tab aktualisiert', async () => {
  const p2 = await ctx.newPage();
  await p2.goto(url('', '#liste'));
  await p2.getByTestId('item').first().waitFor();
  await page.getByRole('button', { name: /^Liste/ }).click();
  await page.getByLabel('Artikel hinzufügen').fill('Bananen');
  await page.keyboard.press('Enter');
  await itemName(p2, 'Bananen').waitFor({ timeout: 5000 });
  await p2.close();
});

let anna;
await step('Freundin (Android) tritt per Einladungslink bei und sieht die Liste', async () => {
  const actx = await newPhone('Pixel 7');
  anna = await actx.newPage();
  anna.on('pageerror', (e) => errors.push(e.message)); anna.on('console', (m) => logs.push('ANNA ' + m.text().slice(0, 200))); 
  await anna.goto(url('&beitreten=' + code));
  assert.equal(await anna.getByLabel('Haushaltscode').inputValue(), code);
  await anna.getByLabel('Dein Name').fill('Anna');
  await shot(anna, '02-beitreten');
  await anna.getByRole('button', { name: 'Beitreten' }).click();
  try { await itemName(anna, 'Bananen').waitFor({ timeout: 30000 }); }
  catch (e) { if (shots) await anna.screenshot({ path: path.join(shots, 'anna-fehler.png') }); console.log('ANNA', (await anna.locator('body').innerText()).slice(0, 300)); throw e; }
  await anna.getByRole('button', { name: /^Mehr/ }).click();
  await anna.getByText('Mitglieder: Uwe, Anna').waitFor();
});

await step('Synchronisierung iPhone ↔ Android in beide Richtungen', async () => {
  await anna.getByRole('button', { name: /^Liste/ }).click();
  await anna.getByLabel('Artikel hinzufügen').fill('3 Flaschen Apfelsaft');
  await anna.keyboard.press('Enter');
  await itemName(page, 'Apfelsaft').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Bananen abhaken' }).click();
  await showDone(anna);
  await anna.getByRole('button', { name: 'Bananen wieder offen' }).waitFor({ timeout: 5000 });
  await removeItem(anna, 'Apfelsaft');
  await itemName(page, 'Apfelsaft').waitFor({ state: 'detached', timeout: 5000 });
});

await step('Liste aus der früheren Vorschau wird beim Anlegen übernommen', async () => {
  const pctx = await newPhone('iPhone 13');
  await pctx.addInitScript(() => {
    if (localStorage.getItem('einkaufsapp-local-db')) return;
    localStorage.setItem('einkaufsapp-local-session', 'u1');
    localStorage.setItem('einkaufsapp-local-db', JSON.stringify({ userHousehold: { u1: 'h_x' }, households: { h_x: { name: 'Alt' } }, items: { h_x: { a: { name: 'Senf', qty: 1, unit: 'Glas', done: false }, b: { name: 'Gurken', qty: 2, unit: 'Stk', done: false }, c: { name: 'Erledigt', qty: 1, unit: 'Stk', done: true } } } }));
  });
  const pp = await pctx.newPage();
  await pp.goto(url());
  await pp.getByLabel('Dein Name').fill('Vorschau');
  await pp.getByRole('tab', { name: 'Neuen anlegen' }).click();
  await pp.getByText('Bisherige Liste von diesem Handy übernehmen (2 Artikel)').waitFor();
  await pp.getByRole('button', { name: 'Haushalt anlegen' }).click();
  await itemName(pp, 'Senf').waitFor();
  await itemName(pp, 'Gurken').waitFor();
  assert.equal(await pp.locator('.item-name', { hasText: /^Erledigt$/ }).count(), 0);
  await pctx.close();
});

await step('Freund mit eigenem Haushalt sieht nichts von euch', async () => {
  const mctx = await newPhone('Galaxy S9+');
  const max = await mctx.newPage();
  await max.goto(url());
  await max.getByLabel('Dein Name').fill('Max');
  await max.getByRole('button', { name: 'Haushalt anlegen' }).click();
  await max.getByText('Die Liste ist leer.').waitFor();
  await max.getByLabel('Artikel hinzufügen').fill('Bier');
  await max.keyboard.press('Enter');
  await itemName(max, 'Bier').waitFor();
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.item-name', { hasText: /^Bier$/ }).count(), 0);
  await max.getByRole('button', { name: /^Mehr/ }).click();
  assert.notEqual((await max.getByTestId('household-code').innerText()).trim(), code);
  await mctx.close();
});

await step('Falscher Code wird abgelehnt', async () => {
  const fctx = await newPhone('iPhone 13');
  const f = await fctx.newPage();
  await f.goto(url());
  await f.getByLabel('Dein Name').fill('Fremd');
  await f.getByRole('tab', { name: 'Ich habe schon einen Haushalt' }).click();
  await f.getByLabel('Haushaltscode').fill('FALSCH12');
  await f.getByRole('button', { name: 'Beitreten' }).click();
  await f.getByRole('alert').filter({ hasText: 'gibt es nicht' }).waitFor();
  await fctx.close();
});

await step('Eigener Code wie eine PIN: zu einfach abgelehnt, merkbarer Code klappt, alter gilt nicht mehr', async () => {
  await page.getByRole('button', { name: /^Mehr/ }).click();
  await page.getByRole('button', { name: 'Eigenen Code wählen' }).click();
  await page.getByLabel('Eigener Code').fill('1234');
  await page.getByRole('button', { name: 'Diesen Code nehmen' }).click();
  await page.getByRole('alert').filter({ hasText: 'mindestens 4 Ziffern' }).waitFor();
  await page.getByLabel('Eigener Code').fill('Sonne 1234');
  await page.getByRole('button', { name: 'Diesen Code nehmen' }).click();
  await page.getByRole('alert').filter({ hasText: 'zu leicht' }).waitFor();
  await page.getByLabel('Eigener Code').fill('Sonne-4711' + VARIANT.toUpperCase());
  await page.getByRole('button', { name: 'Diesen Code nehmen' }).click();
  await page.waitForFunction((v) => document.querySelector('[data-testid="household-code"]')?.textContent === 'SONNE4711' + v, VARIANT.toUpperCase());
  const fctx = await newPhone('iPhone 13');
  const f = await fctx.newPage();
  await f.goto(url('&beitreten=' + code));
  await f.getByLabel('Dein Name').fill('Fremd');
  await f.getByRole('button', { name: 'Beitreten' }).click();
  await f.getByRole('alert').filter({ hasText: 'gibt es nicht' }).waitFor();
  await fctx.close();
});

await step('Abmelden und mit Code auf neuem Handy wieder hinein', async () => {
  code = (await page.getByTestId('household-code').innerText()).trim();
  await page.getByRole('button', { name: 'Auf diesem Gerät abmelden' }).click();
  await page.getByText(code).first().waitFor();
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await page.getByRole('heading', { name: 'Einkauf' }).waitFor();
  // Auf demselben Handy: Haushalt ist gemerkt, ein Tipp genügt
  await page.getByRole('button', { name: /Weiter mit/ }).filter({ hasText: code }).click();
  await page.getByRole('button', { name: /^Liste/ }).click();
  await showDone(page);
  await itemName(page, 'Bananen').waitFor();
});

await step('Android-Handy: Layout ohne seitliches Scrollen', async () => {
  await anna.getByRole('button', { name: /^Liste/ }).click();
  await anna.getByLabel('Artikel hinzufügen').fill('2 Liter Vollmilch, 10 Eier, eine Packung Spülmaschinentabs');
  await anna.keyboard.press('Enter');
  for (const tab of ['Liste', 'Sparen', 'Tour', 'Mehr']) {
    await anna.getByRole('button', { name: new RegExp('^' + tab) }).click();
    await anna.waitForTimeout(400);
    const overflow = await anna.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `${tab}: ${overflow}px zu breit`);
    await shot(anna, `09-android-${tab.toLowerCase()}`);
  }
});

await step('Keine Fehler in der Konsole', async () => {
  assert.deepEqual(errors.filter((e) => !/favicon|404|ERR_TUNNEL/i.test(e)), []);
});

await step('Offline im Laden: App startet ohne Netz, Liste abhakbar, Änderungen kommen später an', async () => {
  const octx = await newPhone('iPhone 13');
  const o = await octx.newPage();
  await o.goto(url('&beitreten=' + code));
  await o.getByLabel('Dein Name').fill('Offline');
  await o.getByRole('button', { name: 'Beitreten' }).click();
  await o.getByRole('button', { name: /^Liste/ }).click();
  await o.getByTestId('item').first().waitFor();
  await o.waitForFunction(() => navigator.serviceWorker?.controller != null || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 });
  await o.reload(); // damit der Service Worker die Seite sicher im Speicher hat
  await o.getByTestId('item').first().waitFor();
  await o.waitForTimeout(1500);
  await octx.setOffline(true);
  await o.reload();
  await o.getByTestId('item').first().waitFor({ timeout: 20000 });
  await o.getByLabel('Artikel hinzufügen').fill('Offlinesenf');
  await o.keyboard.press('Enter');
  await itemName(o, 'Offlinesenf').waitFor();
  await o.waitForTimeout(1500);
  assert.equal(await page.locator('.item-name', { hasText: /^Offlinesenf$/ }).count(), 0);
  await octx.setOffline(false);
  await page.getByRole('button', { name: /^Liste/ }).click();
  await itemName(page, 'Offlinesenf').waitFor({ timeout: 30000 });
  await octx.close();
});

await browser.close();
server.kill();
if (failed) console.log(logs.filter((l) => /DBG/.test(l)).join('\n'));
console.log(results.join('\n'));
console.log(failed ? `\n${failed} Test(s) fehlgeschlagen` : `\nAlle ${results.length} Tests bestanden`);
process.exit(failed ? 1 : 0);
