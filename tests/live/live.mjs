// Prüft die veröffentlichte App im echten Netz (läuft in GitHub Actions nach jeder Veröffentlichung).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const ROOT = process.env.LIVE_URL ?? 'https://kommandozentrale-git.github.io/einkaufsapp/';
// Alle Versionen prüfen: v1 = bisherige Liste (unverändert), v2 = nach Warengruppen, v3 = Kacheln
const TARGETS = (process.env.VARIANTS ?? 'v1,v2,v3').split(',').map((v) => ({ v, url: v === 'v1' ? ROOT : ROOT + v + '/' }));
const browser = await chromium.launch();
const results = [];
let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push(`✓ ${name}`); }
  catch (e) { failed++; results.push(`✗ ${name}\n   ${String(e.message).split('\n')[0]}`); }
}

const row = (p, n) => p.getByTestId('item').filter({ has: p.locator('.item-name', { hasText: new RegExp('^' + n + '$') }) }).first();
const qtyOf = async (p, n) => { const t = (await row(p, n).getByTestId('qty').innerText()).trim(); return t === '' ? '1' : t.split(' ')[0]; };

for (const { v, url: URL_ } of TARGETS)
for (const device of ['iPhone 13', 'Pixel 7']) {
  const ctx = await browser.newContext({ ...devices[device], locale: 'de-DE' });
  ctx.setDefaultTimeout(20000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/data\/offers|404|ERR_TUNNEL_CONNECTION_FAILED/.test(m.text())) errors.push(m.text()); });
  const tag = `[${v} ${device}]`;

  await step(`${tag} Seite lädt über HTTPS`, async () => {
    // Funktionsprüfung im Vorschau-Modus (?lokal), damit keine Testdaten in eurem Firebase landen
    const res = await page.goto(URL_ + '?lokal');
    assert.equal(res.status(), 200);
    await page.getByRole('heading', { name: 'Einkauf' }).waitFor();
  });
  await step(`${tag} Installierbar: Manifest, Icons, Offline-Speicher`, async () => {
    const man = await page.evaluate(async () => {
      const href = document.querySelector('link[rel=manifest]').href;
      return (await fetch(href)).json();
    });
    assert.equal(man.display, 'standalone');
    for (const icon of man.icons) {
      const ok = await page.evaluate(async (src) => (await fetch(new URL(src, document.querySelector('link[rel=manifest]').href))).status, icon.src);
      assert.equal(ok, 200, `${icon.src}: ${ok}`);
    }
    const apple = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=apple-touch-icon]').href)).status);
    assert.equal(apple, 200);
    const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
    assert.ok(sw, 'Service Worker nicht aktiv');
  });
  await step(`${tag} Haushalt anlegen`, async () => {
    await page.getByLabel('Dein Name').fill('Test');
    await page.getByRole('button', { name: 'Haushalt anlegen' }).click();
    await page.getByRole('heading', { name: 'Einkaufsliste' }).waitFor();
  });
  await step(`${tag} Artikel mit Mengen per Satz`, async () => {
    await page.getByLabel('Artikel hinzufügen').fill('2 Liter Milch, 500 g Hackfleisch und Brot');
    await page.keyboard.press('Enter');
    await page.getByTestId('item').nth(2).waitFor();
    const names = await page.locator('.item-name').allInnerTexts();
    // v1 in Eingabe-Reihenfolge, v2/v3 nach Warengruppen im Laden (Brot, Milch, Fleisch)
    assert.deepEqual(names, v === 'v1' ? ['Milch', 'Hackfleisch', 'Brot'] : ['Brot', 'Milch', 'Hackfleisch']);
    assert.equal(await qtyOf(page, 'Milch'), '2');
    assert.equal(await qtyOf(page, 'Hackfleisch'), '500');
    assert.equal(await qtyOf(page, 'Brot'), '1');
  });
  await step(`${tag} Menge ändern und abhaken`, async () => {
    if (v === 'v3') {
      await page.getByRole('button', { name: 'Brot bearbeiten' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'mehr' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Fertig' }).click();
    } else await row(page, 'Brot').getByRole('button', { name: 'mehr' }).click();
    for (let i = 0; i < 50 && (await qtyOf(page, 'Brot')) !== '2'; i++) await page.waitForTimeout(100);
    assert.equal(await qtyOf(page, 'Brot'), '2');
    await page.getByRole('button', { name: 'Brot abhaken' }).click();
    await page.getByText({ v1: 'Erledigt (1)', v2: 'Im Wagen (1)', v3: 'Zuletzt gekauft (1)' }[v]).waitFor();
  });
  await step(`${tag} Produkt wählen: Sorte festlegen`, async () => {
    if (v === 'v3') { await page.getByRole('button', { name: 'Milch bearbeiten' }).click(); await page.getByRole('button', { name: /Produkt & Geschäft wählen/ }).click(); }
    else await page.getByRole('button', { name: 'Produkt für Milch wählen' }).click();
    const dlg = page.getByRole('dialog', { name: 'Produkt für Milch wählen' });
    await dlg.getByLabel('Sorte oder Marke').fill('fettarm');
    await dlg.getByRole('button', { name: 'Fertig' }).click();
    await row(page, 'Milch').getByText('fettarm').waitFor();
  });
  await step(`${tag} Favoriten: Strichcode im Foto wird gelesen`, async () => {
    await page.getByRole('button', { name: /^Favoriten/ }).click();
    await page.getByTestId('fav-photo').setInputFiles(new URL('../fixtures/strichcode.jpg', import.meta.url).pathname);
    const draft = page.getByRole('dialog', { name: 'Neuer Favorit' });
    await draft.waitFor({ timeout: 30000 });
    const t = await draft.innerText();
    assert.ok(!t.includes('Kein Strichcode'), 'Strichcode nicht erkannt');
    await draft.getByLabel('Name des Produkts').fill('Testmilch');
    await draft.getByRole('button', { name: 'Als Favorit speichern' }).click();
    await page.getByTestId('favorite').filter({ hasText: 'Testmilch' }).waitFor();
  });
  await step(`${tag} Favorit auf die Liste`, async () => {
    await page.getByLabel('Favorit eintippen').fill('Butter');
    await page.getByRole('button', { name: 'Favorit speichern' }).click();
    const fav = page.getByTestId('favorite').filter({ hasText: 'Butter' });
    await fav.getByRole('button', { name: 'Auf die Liste' }).click();
    await fav.getByRole('button', { name: 'Steht auf der Liste' }).waitFor();
  });
  if (device === 'iPhone 13') await step(`${tag} Kassenbon (Versuch) wird auf dem Handy gelesen`, async () => {
    await page.getByRole('button', { name: /^Ausgaben/ }).click();
    await page.getByTestId('receipt-photo').setInputFiles(new URL('../fixtures/kassenbon.jpg', import.meta.url).pathname);
    const box = page.getByRole('group', { name: 'Erkannte Artikel' });
    await box.waitFor({ timeout: 120000 });
    const n = await box.getByLabel('Artikelname').count();
    assert.ok(n >= 3, `nur ${n} Artikel erkannt`);
    await box.getByRole('button', { name: 'Verwerfen' }).click();
  });
  await step(`${tag} Sparen, Tour und Mehr öffnen sich`, async () => {
    await page.getByRole('button', { name: /^Sparen/ }).click();
    await page.getByRole('heading', { name: 'Sparen' }).waitFor();
    await page.getByRole('button', { name: /^Tour/ }).click();
    await page.getByRole('heading', { name: 'Einkaufstour' }).waitFor();
    await page.getByRole('button', { name: /^Mehr/ }).click();
    const code = (await page.getByTestId('household-code').innerText()).trim();
    assert.match(code, /^[A-Z0-9]{8}$/);
  });
  await step(`${tag} Nach Neuladen ist alles noch da`, async () => {
    await page.reload();
    await page.getByRole('button', { name: /^Liste/ }).click();
    await page.locator('.item-name').filter({ hasText: /^Milch$/ }).waitFor();
  });
  await step(`${tag} Offline startbar`, async () => {
    await ctx.setOffline(true);
    await page.reload();
    await page.getByRole('button', { name: /^Liste/ }).waitFor();
    await ctx.setOffline(false);
  });
  await step(`${tag} Kein seitliches Scrollen`, async () => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `${overflow}px zu breit`);
  });
  await step(`${tag} Keine Fehler`, async () => assert.deepEqual(errors, [], errors.join(" | ")));
  await ctx.close();
}

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} Live-Test(s) fehlgeschlagen` : `\nAlle ${results.length} Live-Tests bestanden`);
process.exit(failed ? 1 : 0);
