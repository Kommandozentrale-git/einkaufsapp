// Setzt in jeder gebauten Version eine eindeutige App-Kennung (id) und einen eigenen Kurznamen.
import fs from 'node:fs';
const site = process.argv[2] ?? 'site';
const versionen = [
  { ordner: '', id: '/einkaufsapp/', kurz: 'Einkauf' },
  { ordner: 'v2/', id: '/einkaufsapp/v2/', kurz: 'Einkauf 2' },
  { ordner: 'v3/', id: '/einkaufsapp/v3/', kurz: 'Einkauf 3' },
];
for (const v of versionen) {
  const datei = `${site}/${v.ordner}manifest.webmanifest`;
  const m = JSON.parse(fs.readFileSync(datei, 'utf8'));
  m.id = v.id;
  m.start_url = './';
  m.scope = './';
  m.short_name = v.kurz;
  fs.writeFileSync(datei, JSON.stringify(m, null, 2) + '\n');
  console.log(`${datei}: id ${m.id}, Name ${m.short_name}`);
}
