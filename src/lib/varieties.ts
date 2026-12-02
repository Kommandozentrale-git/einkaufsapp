// Gängige Sorten und Marken für häufige Artikel: als Vorschlag beim Hinzufügen und bei „Produkt wählen“.
import type { Unit } from './parser';
import { normalize } from './savings';

export interface Variety { sorts: string[]; brands?: string[]; pack?: { qty: number; unit: Unit; auto?: boolean } }

const V: Record<string, Variety> = {
  toast: { sorts: ['Buttertoast', 'Sandwichtoast', 'Weizentoast', 'Vollkorntoast', 'Dinkeltoast', 'Mehrkorntoast'], brands: ['Golden Toast', 'Harry', 'Lieken Urkorn', 'Eigenmarke'] },
  brot: { sorts: ['Mischbrot', 'Vollkornbrot', 'Roggenbrot', 'Bauernbrot', 'Dinkelbrot', 'Weißbrot'], brands: ['vom Bäcker', 'abgepackt', 'geschnitten'] },
  broetchen: { sorts: ['Weizen', 'Körner', 'Laugen', 'Dinkel', 'zum Aufbacken'] },
  wasser: { sorts: ['still', 'medium', 'spritzig (classic)'], brands: ['Gerolsteiner', 'Adelholzener', 'Volvic', 'Bad Brückenauer', 'Eigenmarke'], pack: { qty: 1, unit: 'Kasten' } },
  mineralwasser: { sorts: ['still', 'medium', 'spritzig (classic)'], brands: ['Gerolsteiner', 'Adelholzener', 'Volvic', 'Bad Brückenauer', 'Eigenmarke'], pack: { qty: 1, unit: 'Kasten' } },
  eier: { sorts: ['Freiland', 'Bio', 'Bodenhaltung', 'Größe M', 'Größe L'], pack: { qty: 10, unit: 'Stk', auto: true } },
  milch: { sorts: ['Vollmilch 3,5 %', 'fettarm 1,5 %', 'H-Milch', 'Frischmilch', 'laktosefrei', 'Hafermilch'], brands: ['Weihenstephan', 'Bärenmarke', 'Eigenmarke'] },
  butter: { sorts: ['Süßrahm', 'Sauerrahm', 'gesalzen', 'streichzart'], brands: ['Kerrygold', 'Meggle', 'Weihenstephan', 'Eigenmarke'] },
  kaese: { sorts: ['Gouda jung', 'Gouda mittelalt', 'Emmentaler', 'Bergkäse', 'Mozzarella', 'Feta', 'Scheiben', 'am Stück', 'gerieben'], brands: ['Milram', 'Leerdammer', 'Bergader', 'Eigenmarke'] },
  joghurt: { sorts: ['Natur 3,5 %', 'Natur 1,5 %', 'griechisch', 'Frucht', 'Skyr'], brands: ['Weihenstephan', 'Ehrmann', 'Müller', 'Eigenmarke'] },
  quark: { sorts: ['Magerquark', '20 %', '40 %', 'Kräuterquark'] },
  sahne: { sorts: ['Schlagsahne 30 %', 'Kochsahne', 'Sprühsahne', 'Saure Sahne'] },
  fleisch: { sorts: ['Hackfleisch', 'Schnitzel', 'Gulasch', 'Hähnchenbrust', 'Steak', 'Braten', 'Geschnetzeltes'], brands: ['Rind', 'Schwein', 'Geflügel', 'Bio'] },
  obst: { sorts: ['Äpfel', 'Bananen', 'Trauben', 'Mandarinen', 'Birnen', 'Beeren'] },
  gemuese: { sorts: ['Gurke', 'Tomaten', 'Paprika', 'Zucchini', 'Möhren', 'Brokkoli', 'Salat'] },
  getraenke: { sorts: ['Wasser', 'Saft', 'Cola', 'Limo', 'Bier', 'Eistee'] },
  wurst: { sorts: ['Aufschnitt', 'Salami', 'Schinken', 'Lyoner', 'Bierschinken', 'Leberwurst', 'Wiener', 'Bratwurst'] },
  aufschnitt: { sorts: ['gemischt', 'Salami', 'Kochschinken', 'Lyoner', 'Bierschinken', 'Geflügel'] },
  schinken: { sorts: ['Kochschinken', 'Lachsschinken', 'Rohschinken', 'Schwarzwälder', 'Schinkenwürfel'] },
  salami: { sorts: ['Pfeffersalami', 'Rindersalami', 'Geflügelsalami', 'Mini'] },
  hackfleisch: { sorts: ['gemischt', 'Rind', 'Schwein', 'Geflügel'], pack: { qty: 500, unit: 'g', auto: true } },
  haehnchen: { sorts: ['Brustfilet', 'Schenkel', 'ganz', 'Geschnetzeltes'] },
  wuerstchen: { sorts: ['Wiener', 'Frankfurter', 'Geflügel', 'Nürnberger'] },
  bratwurst: { sorts: ['Fränkische', 'Nürnberger', 'Thüringer', 'Grobe'] },
  saft: { sorts: ['Orangensaft', 'Apfelsaft', 'Multivitamin', 'Apfelschorle'], brands: ['Hohes C', 'granini', 'Eigenmarke'] },
  cola: { sorts: ['normal', 'Zero', 'light', 'Mix'], brands: ['Coca-Cola', 'Pepsi', 'Afri', 'Eigenmarke'] },
  bier: { sorts: ['Pils', 'Helles', 'Weizen', 'Radler', 'alkoholfrei'], brands: ['Sixpack', 'Einzelflasche'], pack: { qty: 1, unit: 'Kasten' } },
  wein: { sorts: ['Rotwein', 'Weißwein', 'Rosé', 'Frankenwein', 'trocken', 'lieblich'] },
  kaffee: { sorts: ['Bohnen', 'gemahlen', 'Pads', 'Kapseln', 'entkoffeiniert'], brands: ['Jacobs', 'Dallmayr', 'Tchibo', 'Lavazza', 'Eigenmarke'] },
  tee: { sorts: ['Schwarztee', 'Grüntee', 'Kräutertee', 'Früchtetee', 'Pfefferminze'] },
  nudeln: { sorts: ['Spaghetti', 'Penne', 'Fusilli', 'Farfalle', 'Bandnudeln', 'Vollkorn'], brands: ['Barilla', 'Birkel', 'Eigenmarke'] },
  reis: { sorts: ['Langkorn', 'Basmati', 'Jasmin', 'Milchreis', 'Kochbeutel'] },
  mehl: { sorts: ['Type 405', 'Type 550', 'Dinkel 630', 'Vollkorn'] },
  zucker: { sorts: ['weiß', 'braun', 'Puderzucker', 'Gelierzucker'] },
  aepfel: { sorts: ['Elstar', 'Braeburn', 'Gala', 'Pink Lady', 'Jonagold', 'Granny Smith'] },
  kartoffeln: { sorts: ['festkochend', 'vorwiegend festkochend', 'mehligkochend', 'Drillinge'], pack: { qty: 2.5, unit: 'kg', auto: true } },
  tomaten: { sorts: ['Rispentomaten', 'Cherrytomaten', 'Strauchtomaten', 'Fleischtomaten'] },
  zwiebeln: { sorts: ['gelb', 'rot', 'Frühlingszwiebeln', 'Schalotten'] },
  paprika: { sorts: ['rot', 'gelb', 'grün', 'Mix'] },
  klopapier: { sorts: ['3-lagig', '4-lagig', 'Recycling'], brands: ['Zewa', 'Hakle', 'Eigenmarke'], pack: { qty: 1, unit: 'Pck', auto: true } },
  toilettenpapier: { sorts: ['3-lagig', '4-lagig', 'Recycling'], brands: ['Zewa', 'Hakle', 'Eigenmarke'], pack: { qty: 1, unit: 'Pck', auto: true } },
  kuechenrolle: { sorts: ['2-lagig', '3-lagig'], brands: ['Zewa', 'Bounty', 'Eigenmarke'] },
  waschmittel: { sorts: ['Vollwaschmittel', 'Colorwaschmittel', 'Feinwaschmittel', 'Pulver', 'flüssig', 'Pods'], brands: ['Persil', 'Ariel', 'Eigenmarke'] },
  spuelmittel: { sorts: ['Original', 'Balsam', 'Zitrone'], brands: ['Pril', 'Fairy', 'Eigenmarke'] },
  zahnpasta: { sorts: ['Kariesschutz', 'Sensitiv', 'Whitening', 'Kinder'], brands: ['Elmex', 'Colgate', 'Signal', 'Eigenmarke'] },
  shampoo: { sorts: ['normales Haar', 'Anti-Schuppen', 'trockenes Haar', 'Kinder'] },
  chips: { sorts: ['Paprika', 'Salz', 'Sour Cream', 'Chili'], brands: ['Funny-frisch', 'Pringles', 'Lorenz', 'Eigenmarke'] },
  schokolade: { sorts: ['Vollmilch', 'Zartbitter', 'Nuss', 'weiß'], brands: ['Milka', 'Ritter Sport', 'Lindt', 'Eigenmarke'] },
  muesli: { sorts: ['Früchte', 'Schoko', 'Knusper', 'ohne Zucker'] },
  marmelade: { sorts: ['Erdbeere', 'Kirsche', 'Aprikose', 'Himbeere'] },
  pizza: { sorts: ['Salami', 'Margherita', 'Thunfisch', 'Schinken', 'Hawaii'], brands: ['Dr. Oetker', 'Wagner', 'Eigenmarke'] },
  eis: { sorts: ['Vanille', 'Schoko', 'Stracciatella', 'Stieleis'] },
  katzenfutter: { sorts: ['Nassfutter', 'Trockenfutter', 'Snacks'] },
  hundefutter: { sorts: ['Nassfutter', 'Trockenfutter', 'Snacks'] },
};

const KEYS = Object.keys(V);

/** Sorten und Marken für einen Artikel, z. B. "Toast" -> Buttertoast, Sandwichtoast …; null wenn unbekannt oder schon genau. */
export function varietiesFor(name: string): Variety | null {
  const n = normalize(name);
  if (n.includes(' ')) return null; // "Bio Eier", "Gouda jung": schon genauer
  for (const k of KEYS) if (n === k || n === k + 'n' || n === k + 's' || n === k + 'e' || n + 'n' === k || n + 'e' === k || n + 'er' === k) return V[k];
  return null;
}

/** Für „Produkt wählen“: auch bei genaueren Namen nach dem Grundwort schauen ("Weizen Toast" -> Toast). */
export function varietiesForAny(name: string): Variety | null {
  const exact = varietiesFor(name);
  if (exact) return exact;
  const words = normalize(name).split(' ');
  return words.length > 1 ? varietiesFor(words[words.length - 1]) : null;
}

/** Ganze Packung statt 1 Stück, wenn keine Menge gesagt wurde (z. B. "Eier" -> 10 Stk). */
export function defaultPack(name: string, qty: number, unit: Unit): { qty: number; unit: Unit } | null {
  if (qty !== 1 || unit !== 'Stk') return null;
  const p = varietiesFor(name)?.pack;
  return p?.auto ? { qty: p.qty, unit: p.unit } : null;
}

export function noteHas(note: string, word: string): boolean {
  return note.split(',').some((x) => x.trim().toLowerCase() === word.toLowerCase());
}
