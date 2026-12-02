// Prüft die veröffentlichte App im echten Netz (läuft in GitHub Actions nach jeder Veröffentlichung).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const URL_ = process.env.LIVE_URL ?? 'https://kommandozentrale-git.github.io/einkaufsapp/';
const browser = await chromium.launch();
const results = [];
let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push(`✓ ${name}`); }
  catch (e) { failed++; results.push(`✗ ${name}\n   ${String(e.message).split('\n')[0]}`); }
}

for (const device of ['iPhone 13', 'Pixel 7']) {
  const ctx = await browser.newContext({ ...devices[device], locale: 'de-DE' });
  ctx.setDefaultTimeout(20000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/data\/offers|404/.test(m.text())) errors.push(m.text()); });
  const tag = `[${device}]`;

  await step(`${tag} Seite lädt über HTTPS`, async () => {
    const res = await page.goto(URL_);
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
    assert.deepEqual(await page.locator('.item-name').allInnerTexts(), ['Milch', 'Hackfleisch', 'Brot']);
    assert.deepEqual(await page.getByTestId('qty').allInnerTexts(), ['2', '500', '1']);
  });
  await step(`${tag} Menge ändern und abhaken`, async () => {
    await page.getByTestId('item').nth(2).getByRole('button', { name: 'mehr' }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="qty"]')[2]?.textContent === '2');
    await page.getByRole('button', { name: 'Brot abhaken' }).click();
    await page.getByText('Erledigt (1)').waitFor();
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
    await page.getByRole('button', { name: 'Milch', exact: true }).waitFor();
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
  await step(`${tag} Keine Fehler`, async () => assert.deepEqual(errors, []));
  await ctx.close();
}

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} Live-Test(s) fehlgeschlagen` : `\nAlle ${results.length} Live-Tests bestanden`);
process.exit(failed ? 1 : 0);
