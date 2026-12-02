// Prüft den echten Abgleich über Firebase auf der veröffentlichten Seite, versionsübergreifend:
// iPhone (Version 1) legt an, Android (Version 2) tritt mit Code bei, ein drittes Handy (Version 3) auch,
// ein Fremder mit eigenem Haushalt sieht nichts. Danach verlassen alle Testhaushalte wieder.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const ROOT = process.env.LIVE_URL ?? 'https://kommandozentrale-git.github.io/einkaufsapp/';
const browser = await chromium.launch();
const results = [];
let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push(`✓ ${name}`); }
  catch (e) { failed++; results.push(`✗ ${name}\n   ${String(e.message).split('\n')[0]}`); }
}
const errors = [];
async function phone(device, path) {
  const ctx = await browser.newContext({ ...devices[device], locale: 'de-DE' });
  ctx.setDefaultTimeout(25000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${device}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/data\/offers|404|ERR_TUNNEL|openfoodfacts/.test(m.text())) errors.push(`${device}: ${m.text()}`); });
  await p.goto(ROOT + path);
  return p;
}
const name = (p, n) => p.locator('.item-name').filter({ hasText: new RegExp('^' + n + '$') }).first();
const tag = Array.from({ length: 4 }, () => 'abcdefghjkmnpqrstuvwxyz'[Math.floor(Math.random() * 23)]).join('');
const MILCH = `Testmilch${tag}`;
const SAFT = `Testsaft${tag}`;
const BROT = `Testbrot${tag}`;

const uwe = await phone('iPhone 13', '');
const anna = await phone('Pixel 7', 'v2/');
let code = '';

await step('Version 1 (iPhone): Haushalt anlegen ohne E-Mail', async () => {
  await uwe.getByLabel('Dein Name').fill('Test');
  await uwe.getByRole('button', { name: 'Haushalt anlegen' }).click();
  await uwe.getByLabel('Artikel hinzufügen').fill(`2 Liter ${MILCH}`);
  await uwe.keyboard.press('Enter');
  await name(uwe, MILCH).waitFor();
  await uwe.getByRole('button', { name: /^Mehr/ }).click();
  code = (await uwe.getByTestId('household-code').innerText()).trim();
  assert.match(code, /^[A-Z0-9]{8}$/);
});

await step('Version 2 (Android): mit Haushaltscode beitreten und Liste sehen', async () => {
  await anna.getByLabel('Dein Name').fill('Test2');
  await anna.getByRole('tab', { name: 'Ich habe schon einen Haushalt' }).click();
  await anna.getByLabel('Haushaltscode').fill(code);
  await anna.getByRole('button', { name: 'Beitreten' }).click();
  await name(anna, MILCH).waitFor({ timeout: 30000 });
});

await step('Abgleich in beide Richtungen (live)', async () => {
  await anna.getByLabel('Artikel hinzufügen').fill(SAFT);
  await anna.keyboard.press('Enter');
  await uwe.getByRole('button', { name: /^Liste/ }).click();
  await name(uwe, SAFT).waitFor({ timeout: 15000 });
  await uwe.getByLabel('Artikel hinzufügen').fill(BROT);
  await uwe.keyboard.press('Enter');
  await name(anna, BROT).waitFor({ timeout: 15000 });
});

const v3 = await phone('iPhone 13', 'v3/');
await step('Version 3: drittes Handy tritt bei und sieht alles', async () => {
  await v3.getByLabel('Dein Name').fill('Test3');
  await v3.getByRole('tab', { name: 'Ich habe schon einen Haushalt' }).click();
  await v3.getByLabel('Haushaltscode').fill(code);
  await v3.getByRole('button', { name: 'Beitreten' }).click();
  for (const n of [MILCH, SAFT, BROT]) await name(v3, n).waitFor({ timeout: 30000 });
});

const fremd = await phone('Pixel 7', 'v2/');
await step('Fremder Haushalt sieht nichts von euch', async () => {
  await fremd.getByLabel('Dein Name').fill('Fremd');
  await fremd.getByRole('button', { name: 'Haushalt anlegen' }).click();
  await fremd.getByLabel('Artikel hinzufügen').waitFor();
  await fremd.waitForTimeout(3000);
  assert.equal(await fremd.locator('.item-name').count(), 0);
});

await step('Falscher Code wird abgelehnt', async () => {
  const f = await phone('Pixel 7', 'v2/');
  await f.getByLabel('Dein Name').fill('Falsch');
  await f.getByRole('tab', { name: 'Ich habe schon einen Haushalt' }).click();
  await f.getByLabel('Haushaltscode').fill('FALSCH99');
  await f.getByRole('button', { name: 'Beitreten' }).click();
  await f.getByRole('alert').waitFor();
});

await step('Aufräumen: Testartikel löschen, Testhaushalte verlassen', async () => {
  await uwe.getByRole('button', { name: /^Liste/ }).click();
  for (const n of [MILCH, SAFT, BROT]) { await uwe.getByRole('button', { name: `${n} löschen` }).click(); await name(uwe, n).waitFor({ state: 'detached' }); }
  for (const p of [anna, v3, uwe, fremd]) {
    await p.getByRole('button', { name: /^Mehr/ }).click();
    await p.getByRole('button', { name: 'Haushalt verlassen' }).click();
    await p.getByRole('button', { name: 'Verlassen', exact: true }).click();
    await p.getByRole('button', { name: /^(Haushalt anlegen|Beitreten)$/ }).waitFor();
  }
});

await step('Keine Fehler', async () => assert.deepEqual(errors, [], errors.join(' | ')));

await browser.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} Firebase-Test(s) fehlgeschlagen` : `\nAlle ${results.length} Firebase-Tests bestanden`);
process.exit(failed ? 1 : 0);
