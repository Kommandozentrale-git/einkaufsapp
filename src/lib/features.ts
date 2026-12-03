// Baukasten: einzelne Bausteine lassen sich unter „Mehr“ ein- und ausschalten (je Gerät).
export interface Feature { id: string; name: string; desc: string; status: 'stabil' | 'Versuch'; default: boolean }

export const FEATURES: Feature[] = [
  { id: 'favoriten', name: 'Favoriten mit Strichcode-Foto', desc: 'Lieblingsprodukte fotografieren, Produkt wird erkannt, Angebote dazu', status: 'stabil', default: true },
  { id: 'produktwahl', name: 'Produkt & Geschäft wählen', desc: 'Bei jedem Artikel genaue Sorte oder Angebot festlegen, App merkt es sich', status: 'stabil', default: true },
  { id: 'bonfavoriten', name: 'Kassenbon füllt Favoriten', desc: 'Was auf einem eingelesenen Kassenbon steht, kommt mit bezahltem Preis in die Favoriten. So sieht die App, ob ein Angebot wirklich günstiger ist als sonst', status: 'Versuch', default: true },
  { id: 'baldliste', name: 'Bald im Angebot auf dem Zettel', desc: 'Oben auf der Einkaufsliste aufklappbar: welche Artikel und Favoriten in den nächsten Tagen ins Angebot kommen, auch wenn es nicht günstiger wird', status: 'stabil', default: true },
  { id: 'sorten', name: 'Sorten- und Markenvorschläge', desc: 'Nach dem Hinzufügen z. B. bei Toast, Wasser oder Käse gängige Sorten und Marken zum Antippen; Eier gleich als ganze Packung', status: 'stabil', default: true },
  { id: 'warten', name: 'Lieber warten?', desc: 'Hinweis am Artikel, wenn er in den nächsten Tagen in euren Läden günstiger wird (laut Prospekt)', status: 'stabil', default: true },
  { id: 'einkaufsmodus', name: 'Einkaufsmodus', desc: 'Großer Knopf „Einkaufen“: Liste zum Abhaken im Laden, Erledigtes rutscht in den Wagen, Bildschirm bleibt an', status: 'stabil', default: true },
  { id: 'wohin', name: 'Wo gibt es was?', desc: 'Beim Einkaufen nach Geschäften aufgeteilt, mit Weg dorthin. Bei jedem Artikel steht, woher die App das weiß: Prospekt, euer Kassenbon, eure Auswahl oder die Produktdatenbank', status: 'stabil', default: true },
  { id: 'ladenreihenfolge', name: 'Liste sortiert sich nach dem Laden', desc: 'Merkt sich im Einkaufsmodus, in welcher Reihenfolge ihr im Geschäft die Warengruppen abhakt, und sortiert beim nächsten Mal so', status: 'Versuch', default: true },
  { id: 'favhinweis', name: 'Favoriten im Angebot vorschlagen', desc: 'Oben in der Liste: „Eure Coca-Cola ist bei Aldi im Angebot – auf die Liste?“, nur passende Angebote in euren Geschäften', status: 'stabil', default: true },
  { id: 'schnell', name: 'Oft gekauft / Schnell hinzufügen', desc: 'Leiste mit euren häufigsten Artikeln über der Liste (Version 2 und 3)', status: 'stabil', default: true },
  { id: 'grundpreis', name: 'Grundpreis-Vergleich', desc: 'Bei „was genau?“ Preis je kg bzw. Liter vergleichen: günstigster Grundpreis wird markiert, auf Wunsch danach sortiert', status: 'stabil', default: true },
  { id: 'rezept', name: 'Rezept → Zutaten', desc: '„Lasagne für 6“ eintippen oder sagen: die Zutaten kommen auf die Liste, was ihr schon habt, einfach abwählen (18 bekannte Gerichte)', status: 'Versuch', default: true },
  { id: 'nachkauf', name: 'Nachkauf-Erinnerung', desc: 'Merkt sich, wie oft ihr etwas kauft (z. B. Milch alle 6 Tage), und schlägt es vor, wenn es wieder so weit ist', status: 'Versuch', default: true },
  { id: 'budget', name: 'Budget und Monatsübersicht', desc: 'Unter „Sparen“: was ihr diesen Monat ungefähr ausgegeben und gespart habt, optional mit Monatsbudget', status: 'Versuch', default: true },
  { id: 'werholt', name: 'Wer holt was', desc: 'Artikel einer Person zuweisen; „Ich bin im Laden“ zeigt den anderen, dass jemand gerade einkauft (nur bei mehreren im Haushalt)', status: 'Versuch', default: true },
  { id: 'umweg', name: 'Lohnt sich der Umweg?', desc: 'In der Tour: Fahrt in den zweiten Ort (ca. 0,30 € je km) gegen das, was ihr dort günstiger bekommt', status: 'Versuch', default: true },
  { id: 'karten', name: 'Kundenkarten', desc: 'Payback, DeutschlandCard & Co. als Strichcode in der App, zum Vorzeigen an der Kasse; bleiben nur auf diesem Handy', status: 'stabil', default: true },
  { id: 'gemini', name: 'KI-Erkennung mit Gemini', desc: 'Liest Kassenbons genauer und erkennt Produkte auch ohne Strichcode. Braucht Firebase mit eingeschaltetem „AI Logic“ (kostenlos, mit Tageslimit).', status: 'Versuch', default: false },
  { id: 'bonmonat', name: 'Ausgaben je Warengruppe', desc: 'Aus euren Kassenbons: wie viel ihr im Monat insgesamt und z. B. für Fleisch oder Süßes ausgegeben habt. Falsch zugeordnete Artikel antippen und berichtigen. Bons merken sich außerdem, wo es was gibt', status: 'Versuch', default: true },
  { id: 'bon', name: 'Kassenbon einlesen', desc: 'Bon fotografieren, Preise werden als eure Normalpreise übernommen', status: 'Versuch', default: true },
];

const KEY = 'einkaufsapp-features';
type State = Record<string, boolean>;
let listeners: (() => void)[] = [];

function read(): State {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; }
}
export function isOn(id: string): boolean {
  const s = read();
  return id in s ? !!s[id] : FEATURES.find((f) => f.id === id)?.default ?? true;
}
export function setOn(id: string, on: boolean) {
  const s = read();
  s[id] = on;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* egal */ }
  listeners.forEach((l) => l());
}
export function onFeatures(l: () => void) {
  listeners.push(l);
  return () => { listeners = listeners.filter((x) => x !== l); };
}
