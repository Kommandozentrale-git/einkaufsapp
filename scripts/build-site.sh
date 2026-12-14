#!/usr/bin/env bash
# Baut alle Versionen in einen Ordner "site":
#   /einkaufsapp/     Version 1 (eingefroren auf Zweig version-1, bleibt unverändert)
#   /einkaufsapp/v2/  Version 2: Liste nach Warengruppen
#   /einkaufsapp/v3/  Version 3: Kacheln zum Antippen
# Angebote (data/offers) liegen einmal oben und werden von allen Versionen genutzt.
set -euo pipefail
ROOT=$(pwd)
rm -rf site
git fetch --quiet origin version-1:refs/remotes/origin/version-1 || true
rm -rf .v1 && git worktree prune
git worktree add --quiet --detach .v1 origin/version-1
cp src/lib/firebase-config.json .v1/src/lib/firebase-config.json
(cd .v1 && npm ci --silent && npx vite build --outDir "$ROOT/site" --emptyOutDir)
git worktree remove --force .v1
for V in v2 v3; do
  APP_BASE=/einkaufsapp/$V/ VITE_VARIANT=$V npx vite build --outDir "site/$V" --emptyOutDir
  rm -rf "site/$V/data" "site/$V/ocr"
done
rm -rf site/data && cp -r public/data site/data
# Texterkennung für den Kassenbon (einmal für alle Versionen)
rm -rf site/ocr && node scripts/copy-ocr.mjs site/ocr
# Jede Version bekommt eine eigene App-Kennung und einen eigenen Namen.
# Vorher stand überall "id": "./" – das zeigt bei allen drei Versionen auf dieselbe Kennung
# (die Startseite der Adresse). Android hielt sie deshalb für dieselbe App: wer eine
# Version installierte, verlor das Symbol einer anderen.
node scripts/manifeste.mjs site
# Installationsseite auch für Version 1 (v2/v3 bekommen sie über public/)
cp public/installieren.html site/installieren.html
echo "Fertig: $(ls site)"
