// Sichtprüfung mit echten Angeboten: legt eine typische Liste an und macht Bildschirmfotos jeder Ansicht (iPhone-Größe).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const shots = process.env.SHOTS; fs.mkdirSync(shots, { recursive: true });
const PORT = 4180;
const APP_BASE = process.env.APP_BASE ?? '/einkaufsapp/';
const V = process.env.VARIANT ?? 'v2';
const BASE = `http://localhost:${PORT}${APP_BASE}?emulator=127.0.0.1&debug`;
const server = spawn(process.execPath, [path.join(dir, '..', '..', 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(dir, '..', '..'), stdio: 'pipe' });
for (let i = 0; ; i++) { try { if ((await fetch(`http://localhost:${PORT}${APP_BASE}`)).ok) break; } catch {} if (i > 80) throw new Error('Server'); await new Promise((r) => setTimeout(r, 250)); }
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'de-DE' });
ctx.setDefaultTimeout(15000);
await ctx.route('**/world.openfoodfacts.org/**', (r) => r.fulfill({ status: 404, body: '{"status":0}', contentType: 'application/json' }));
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
const shot = async (n, full = true) => { await page.waitForTimeout(450); await page.screenshot({ path: path.join(shots, `${V}-${n}.png`), fullPage: full }); };
const log = [];
await page.goto(BASE);
await page.getByLabel('Dein Name').fill('Uwe');
await page.getByRole('button', { name: 'Haushalt anlegen' }).click();
await page.getByLabel('Artikel hinzufügen').waitFor({ timeout: 60000 });
for (const t of ['Milch, Weizen Toast, Eier, Butter', 'Coca-Cola, 500 g Hackfleisch, Bananen, 1 kg Äpfel', 'Kaffee, Wasser, Gouda, Salami', 'Klopapier, Joghurt, Nudeln, Tomaten, Brot, Fleisch', 'Semmelbrösel Pommes Gewürz Kartoffeln']) {
  await page.getByLabel('Artikel hinzufügen').fill(t); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  const close = page.getByRole('button', { name: 'Vorschlag schließen' }); if (await close.isVisible().catch(() => false)) await close.click();
}
await page.waitForTimeout(2500);
await shot('01-liste');
await page.mouse.wheel(0, 500); await shot('01b-liste-bildschirm', false); await page.mouse.wheel(0, -2000);
await page.getByRole('button', { name: /^Bananen abhaken$/ }).or(page.getByRole('checkbox', { name: /Bananen/ })).first().click().catch(() => {}); await shot('01c-abgehakt'); await page.waitForTimeout(2600); await shot('01d-spaeter');
if (V === 'v3') {
  for (const t of await page.locator('.tile').all()) log.push((await t.innerText()).replace(/\s+/g, ' '));
} else for (const t of await page.getByTestId('item').all()) log.push((await t.innerText()).replace(/\s+/g, ' '));
// Favoriten wie bei Uwe: getippt mit Marke
await page.getByRole('button', { name: /^Favoriten/ }).click();
for (const f of ['CAFET Cappuccino Schoko', 'ja! Extra löslicher Kaffee', 'Coca-Cola Zero', 'Milka Alpenmilch Schokolade', 'Barilla Spaghetti', 'Persil Waschmittel']) {
  await page.getByLabel('Favorit eintippen').fill(f); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
}
await page.getByRole('button', { name: /^Liste/ }).click(); await page.waitForTimeout(800); await shot('01e-liste-mit-favoriten');
for (const tab of ['Sparen', 'Tour', 'Favoriten', 'Mehr']) {
  const b = page.getByRole('button', { name: new RegExp('^' + tab) }); if (!(await b.count())) continue;
  await b.first().click(); await shot('02-' + tab.toLowerCase());
  log.push(`--- ${tab}\n` + (await page.locator('main, .tab').first().innerText()).slice(0, 2500));
}
await page.getByRole('button', { name: /^Liste/ }).click();
// Produktwahl Toast und Hackfleisch
for (const n of ['Weizen Toast', 'Hackfleisch', 'Coca-Cola', 'Eier', 'Kaffee']) {
  const btn = V === 'v3' ? page.getByRole('button', { name: `${n} bearbeiten` }) : page.getByRole('button', { name: `Produkt für ${n} wählen` });
  if (!(await btn.count())) { log.push(`(kein Wahl-Knopf für ${n})`); continue; }
  await btn.first().click(); await page.waitForTimeout(400);
  if (V === 'v3') { const w = page.getByRole('button', { name: /Produkt wählen|Sorte wählen|genau/ }); if (await w.count()) await w.first().click(); }
  await shot('03-wahl-' + n.replace(/\W+/g, ''), false);
  const dlg = page.getByRole('dialog').last(); log.push(`--- Wahl ${n}\n` + (await dlg.innerText()).slice(0, 1500));
  const pick = dlg.locator('.pick').first();
  if (await pick.count()) { await pick.click(); await shot('04-detail-' + n.replace(/\W+/g, ''), false); log.push(`--- Detail ${n}\n` + (await page.getByRole('dialog').last().innerText()).slice(0, 800)); }
  for (let i = 0; i < 3 && (await page.getByRole('dialog').count()); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); const x = page.getByRole('dialog').last().getByRole('button', { name: /Schließen|Zurück|Fertig/ }).first(); if (await page.getByRole('dialog').count() && await x.count()) await x.click().catch(() => {}); }
}
// Geschäfte des Vorschlags wählen, dann Tour mit „Lohnt sich der Weg?“
await page.getByRole('button', { name: /^Sparen/ }).click();
await page.getByRole('button', { name: 'Diese Geschäfte wählen' }).click().catch(() => {});
await page.waitForTimeout(800);
await page.getByRole('button', { name: /^Tour/ }).click();
await shot('06-tour-gewaehlt');
log.push('--- Tour gewählt\n' + (await page.locator('main, .tab').first().innerText()).slice(0, 1500));
await page.getByRole('button', { name: /^Liste/ }).click();
const shop = page.getByTestId('shop-start'); if (await shop.count()) { await shop.click(); await shot('05-einkaufen'); await page.getByRole('button', { name: /Fertig|Einkauf beenden/ }).first().click(); }
fs.writeFileSync(path.join(shots, `${V}-text.txt`), log.join('\n') + '\n\nFEHLER:\n' + errs.join('\n'));
await browser.close(); server.kill(); process.exit(0);
