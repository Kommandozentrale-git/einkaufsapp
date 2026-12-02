// Prüft die Firestore-Sicherheitsregeln im Emulator: Haushalte sind voneinander getrennt.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, arrayUnion, arrayRemove } from 'firebase/firestore';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const env = await initializeTestEnvironment({
  projectId: 'demo-einkauf',
  firestore: { rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
});
await env.clearFirestore();

const uwe = env.authenticatedContext('uwe').firestore();
const anna = env.authenticatedContext('anna').firestore();
const max = env.authenticatedContext('max').firestore();
const anon = env.unauthenticatedContext().firestore();
const results = [];
let failed = 0;
async function t(name, fn) {
  try { await fn(); results.push(`✓ ${name}`); } catch (e) { failed++; results.push(`✗ ${name}: ${e.message}`); }
}

await t('Haushalt anlegen mit sich selbst', () => assertSucceeds(setDoc(doc(uwe, 'households/h1'), { name: 'Uwe', code: 'CODE1234', members: ['uwe'], memberNames: { uwe: 'Uwe' } })));
await t('Haushalt nicht mit fremden Mitgliedern anlegen', () => assertFails(setDoc(doc(max, 'households/hx'), { name: 'x', code: 'X', members: ['max', 'uwe'], memberNames: {} })));
await t('Einladung für eigenen Haushalt', () => assertSucceeds(setDoc(doc(uwe, 'invites/CODE1234'), { hid: 'h1', createdBy: 'uwe' })));
await t('Keine Einladung für fremden Haushalt', () => assertFails(setDoc(doc(max, 'invites/HACK0000'), { hid: 'h1', createdBy: 'max' })));
await t('Eigener Code: fremder Haushalt kann vergebenen Code nicht übernehmen', async () => {
  await setDoc(doc(max, 'households/hm'), { name: 'Max', code: 'X', members: ['max'], memberNames: { max: 'Max' } });
  await assertSucceeds(setDoc(doc(uwe, 'invites/SONNE4711'), { hid: 'h1', createdBy: 'uwe' }));
  await assertFails(setDoc(doc(max, 'invites/SONNE4711'), { hid: 'hm', createdBy: 'max' }));
});
await t('Konto-Zuordnung zum eigenen Haushalt', () => assertSucceeds(setDoc(doc(uwe, 'users/uwe'), { householdId: 'h1' })));
await t('Keine Zuordnung zu fremdem Haushalt', () => assertFails(setDoc(doc(max, 'users/max'), { householdId: 'h1' })));
await t('Artikel anlegen als Mitglied', () => assertSucceeds(setDoc(doc(uwe, 'households/h1/items/i1'), { name: 'Milch', qty: 2, unit: 'l', done: false })));
await t('Fremde sehen den Haushalt nicht', () => assertFails(getDoc(doc(max, 'households/h1'))));
await t('Fremde sehen die Artikel nicht', () => assertFails(getDocs(collection(max, 'households/h1/items'))));
await t('Fremde können keine Artikel schreiben', () => assertFails(setDoc(doc(max, 'households/h1/items/evil'), { name: 'x' })));
await t('Favorit anlegen als Mitglied', () => assertSucceeds(setDoc(doc(uwe, 'households/h1/favorites/f1'), { name: 'Vollmilch', image: 'data:image/jpeg;base64,' + 'A'.repeat(20000), addedBy: 'uwe', createdAt: 1 })));
await t('Fremde sehen keine Favoriten', () => assertFails(getDocs(collection(max, 'households/h1/favorites'))));
await t('Fremde können keine Favoriten schreiben', () => assertFails(setDoc(doc(max, 'households/h1/favorites/x'), { name: 'x' })));
await t('Zu großes Bild wird abgelehnt', () => assertFails(setDoc(doc(uwe, 'households/h1/favorites/f2'), { name: 'x', image: 'A'.repeat(250000) })));
await t('Favorit ohne Namen wird abgelehnt', () => assertFails(setDoc(doc(uwe, 'households/h1/favorites/f3'), { brand: 'x' })));
await t('Ohne Anmeldung nichts lesbar', () => assertFails(getDoc(doc(anon, 'households/h1'))));
await t('Einladungen nicht auflistbar', () => assertFails(getDocs(collection(max, 'invites'))));
await t('Beitritt mit falschem Code scheitert', () => assertFails(updateDoc(doc(max, 'households/h1'), { members: arrayUnion('max'), 'memberNames.max': 'Max', joinCode: 'FALSCH00' })));
await t('Beitritt ohne Code scheitert', () => assertFails(updateDoc(doc(max, 'households/h1'), { members: arrayUnion('max') })));
await t('Beitritt kann keine anderen hinzufügen', () => assertFails(updateDoc(doc(max, 'households/h1'), { members: arrayUnion('max', 'evil'), joinCode: 'CODE1234' })));
await t('Beitritt kann sonst nichts ändern', () => assertFails(updateDoc(doc(max, 'households/h1'), { members: arrayUnion('max'), joinCode: 'CODE1234', name: 'gehackt' })));
await t('Einladung mit Code lesbar', () => assertSucceeds(getDoc(doc(anna, 'invites/CODE1234'))));
await t('Beitritt mit richtigem Code', () => assertSucceeds(updateDoc(doc(anna, 'households/h1'), { members: arrayUnion('anna'), 'memberNames.anna': 'Anna', joinCode: 'CODE1234' })));
await t('Neues Mitglied sieht Artikel', () => assertSucceeds(getDocs(collection(anna, 'households/h1/items'))));
await t('Mitglied kann niemanden hinzufügen', () => assertFails(updateDoc(doc(anna, 'households/h1'), { members: arrayUnion('max') })));
await t('Mitglied ändert Orte', () => assertSucceeds(updateDoc(doc(anna, 'households/h1'), { places: [{ plz: '97437', name: 'Haßfurt', active: true }] })));
await t('Code erneuern: alte Einladung löschen', () => assertSucceeds(deleteDoc(doc(uwe, 'invites/CODE1234'))));
await t('Mit altem Code kein Beitritt mehr', () => assertFails(updateDoc(doc(max, 'households/h1'), { members: arrayUnion('max'), joinCode: 'CODE1234' })));
await t('Fremde können Einladung nicht löschen', async () => {
  await setDoc(doc(uwe, 'invites/NEU12345'), { hid: 'h1', createdBy: 'uwe' });
  await assertFails(deleteDoc(doc(max, 'invites/NEU12345')));
});
await t('Verlassen: sich selbst entfernen', () => assertSucceeds(updateDoc(doc(anna, 'households/h1'), { members: arrayRemove('anna') })));
await t('Nach Verlassen kein Zugriff', () => assertFails(getDocs(collection(anna, 'households/h1/items'))));
await t('Haushalt nicht löschbar', () => assertFails(deleteDoc(doc(uwe, 'households/h1'))));
await t('Angebotsanfrage öffentlich lesbar', async () => {
  await assertSucceeds(setDoc(doc(uwe, 'offerRequests/97437'), { plz: '97437', terms: ['milch'] }));
  await assertSucceeds(getDoc(doc(anon, 'offerRequests/97437')));
});
await t('Angebotsanfrage nur mit gültiger PLZ', () => assertFails(setDoc(doc(uwe, 'offerRequests/abc'), { plz: 'abc', terms: [] })));
await t('Angebotsanfrage ohne Zusatzfelder', () => assertFails(setDoc(doc(uwe, 'offerRequests/97461'), { plz: '97461', terms: [], uid: 'uwe' })));
await t('Angebotsanfrage nicht ohne Anmeldung', () => assertFails(setDoc(doc(anon, 'offerRequests/97461'), { plz: '97461', terms: [] })));

await env.cleanup();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} Regel-Test(s) fehlgeschlagen` : `\nAlle ${results.length} Regel-Tests bestanden`);
assert.equal(failed, 0);
