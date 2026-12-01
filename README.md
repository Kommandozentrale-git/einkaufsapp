# Einkauf – gemeinsame Einkaufsliste

Web-App (PWA) für iPhone und Android: Einkaufsliste per Sprache, Abgleich in Echtzeit zwischen allen Handys eines Haushalts, Prospekt-Angebote für frei wählbare Orte, Kosten- und Sparberechnung, Einkaufsvorschlag und Einkaufstour.

Adresse nach der Einrichtung: https://kommandozentrale-git.github.io/einkaufsapp/

## Einmalige Einrichtung

1. **Repository öffentlich stellen** (kostenlose Veröffentlichung gibt es nur für öffentliche Repositories):
   Settings → General → ganz unten „Change visibility“ → Public.
2. **Veröffentlichung einschalten:** Settings → Pages → Source: „GitHub Actions“.
3. **Firebase** (für den Abgleich zwischen den Handys) auf https://console.firebase.google.com:
   1. Projekt erstellen (Name z. B. *einkaufsapp*, Analytics aus).
   2. Firestore Database → Datenbank erstellen → Standort `europe-west3 (Frankfurt)` → Produktionsmodus.
   3. Firestore Database → Regeln → Inhalt von [`firestore.rules`](firestore.rules) einfügen → Veröffentlichen.
   4. Authentication → Jetzt starten → Anmeldemethoden → **Anonym** aktivieren.
   5. Projekteinstellungen → Meine Apps → Web-App (`</>`) registrieren → den Block mit `apiKey`, `authDomain`, `projectId` … in `src/lib/firebase-config.json` eintragen.

Ohne Firebase-Daten läuft die App im Vorschau-Modus (Daten nur auf dem Gerät).

## Bedienung

- **Start:** Name eingeben, Haushalt anlegen oder mit Haushaltscode beitreten. Keine E-Mail nötig.
- **Haushaltscode:** unter „Mehr“. Damit treten andere bei, und man kommt auf einem neuen Handy wieder hinein. „Neuen Code erzeugen“ macht den alten ungültig.
- **Liste:** Mikrofon antippen und z. B. „zwei Liter Milch, 500 Gramm Hackfleisch und Butter“ sagen. Mengen mit Plus/Minus und Einheit ändern, Namen antippen zum Bearbeiten.
- **Sparen:** größtes Sparpotenzial, weitere Kombinationen, Artikel mit der größten Ersparnis, eigene Preise für Artikel ohne Angebot, Geschäfte selbst wählen (max. 1–3).
- **Tour:** Liste nach Geschäften sortiert, mit Route und Abhaken.
- **Auf den Home-Bildschirm:** iPhone: Safari → Teilen → „Zum Home-Bildschirm“. Android: Chrome → ⋮ → „App installieren“.

## Angebote

`scripts/fetch-offers.mjs` läuft als GitHub Action (nachts komplett, tagsüber alle 30 Minuten für neue Orte und Artikel) und legt die Angebote je Postleitzahl unter `public/data/offers/` ab. Quelle sind die Prospektdaten von Marktguru; eine offizielle Schnittstelle gibt es nicht. Persönliche Coupons (Payback, Lidl Plus, Rewe-App) sind nicht abrufbar; Angebote, die nur mit App oder Karte gelten, werden markiert.

## Entwicklung

```bash
npm ci
npm run dev          # lokale Vorschau
npm run check        # Typprüfung
npm test             # Rechen- und Parser-Tests
npm run test:rules   # Sicherheitsregeln im Firebase-Emulator (Java nötig)
npm run test:e2e     # komplette App im Emulator, iPhone und Android simuliert (Playwright nötig)
```
