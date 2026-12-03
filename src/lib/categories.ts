// Ordnet Artikel automatisch Warengruppen zu, in der typischen Reihenfolge im Supermarkt.
import { normalize } from './savings';

export interface Category { id: string; name: string; emoji: string }

export const CATEGORIES: Category[] = [
  { id: 'obst', name: 'Obst & Gemüse', emoji: '🥦' },
  { id: 'brot', name: 'Brot & Backwaren', emoji: '🥖' },
  { id: 'milch', name: 'Milch & Käse', emoji: '🧀' },
  { id: 'fleisch', name: 'Fleisch & Fisch', emoji: '🥩' },
  { id: 'kuehl', name: 'Kühlregal', emoji: '🥚' },
  { id: 'vorrat', name: 'Vorrat & Konserven', emoji: '🥫' },
  { id: 'gewuerz', name: 'Öl, Gewürze & Soßen', emoji: '🧂' },
  { id: 'fruehstueck', name: 'Frühstück & Aufstrich', emoji: '🍯' },
  { id: 'suess', name: 'Süßes & Snacks', emoji: '🍫' },
  { id: 'kaffee', name: 'Kaffee & Tee', emoji: '☕' },
  { id: 'getraenke', name: 'Getränke', emoji: '🥤' },
  { id: 'tk', name: 'Tiefkühl', emoji: '🧊' },
  { id: 'drogerie', name: 'Drogerie', emoji: '🧴' },
  { id: 'haushalt', name: 'Haushalt', emoji: '🧻' },
  { id: 'tier', name: 'Tierbedarf', emoji: '🐾' },
  { id: 'sonst', name: 'Sonstiges', emoji: '🛒' },
];

const WORDS: Record<string, string[]> = {
  obst: ['apfel', 'aepfel', 'banane', 'birne', 'orange', 'mandarine', 'clementine', 'zitrone', 'limette', 'traube', 'weintraube', 'erdbeere', 'himbeere', 'heidelbeere', 'blaubeere', 'kirsche', 'pfirsich', 'nektarine', 'pflaume', 'kiwi', 'mango', 'ananas', 'melone', 'avocado', 'tomate', 'gurke', 'paprika', 'zwiebel', 'knoblauch', 'karotte', 'moehre', 'salat', 'eisberg', 'rucola', 'spinat', 'brokkoli', 'blumenkohl', 'zucchini', 'aubergine', 'champignon', 'pilz', 'kartoffel', 'suesskartoffel', 'lauch', 'porree', 'sellerie', 'kohlrabi', 'kohl', 'radieschen', 'ingwer', 'petersilie', 'schnittlauch', 'basilikum', 'kraeuter', 'obst', 'gemuese', 'fruehlingszwiebel', 'kuerbis', 'spargel', 'mais', 'bohne gruen', 'feldsalat', 'beere'],
  brot: ['brot', 'broetchen', 'semmel', 'toast', 'baguette', 'croissant', 'brezel', 'breze', 'kuchen', 'laugen', 'vollkornbrot', 'knaeckebrot', 'wraps', 'tortilla', 'zwieback'],
  milch: ['milch', 'butter', 'kaese', 'joghurt', 'jogurt', 'quark', 'sahne', 'schmand', 'creme fraiche', 'frischkaese', 'mozzarella', 'gouda', 'parmesan', 'feta', 'camembert', 'mascarpone', 'skyr', 'kefir', 'buttermilch', 'pudding', 'milchreis', 'hafermilch', 'sojamilch', 'mandelmilch'],
  fleisch: ['fleisch', 'hack', 'hackfleisch', 'haehnchen', 'huhn', 'pute', 'schnitzel', 'steak', 'wurst', 'bratwurst', 'wuerstchen', 'wiener', 'schinken', 'salami', 'aufschnitt', 'speck', 'leberkaese', 'kotelett', 'gulasch', 'rind', 'schwein', 'lachs', 'fisch', 'thunfisch', 'garnele', 'forelle', 'hering', 'mett', 'filet', 'chicken', 'nuggets', 'frikadelle'],
  kuehl: ['ei', 'eier', 'tofu', 'margarine', 'gnocchi', 'spaetzle', 'maultaschen', 'frischpasta', 'tortellini', 'blaetterteig', 'pizzateig', 'hummus', 'feinkost', 'salat fertig'],
  vorrat: ['nudel', 'nudeln', 'spaghetti', 'penne', 'reis', 'mehl', 'zucker', 'linse', 'kichererbse', 'bohne', 'dose', 'konserve', 'mais dose', 'passierte', 'tomatenmark', 'suppe', 'bruehe', 'ravioli', 'backpulver', 'hefe', 'vanillezucker', 'haferflocke', 'muesli', 'cornflakes', 'cerealien', 'kondensmilch', 'paniermehl', 'semmelbroesel', 'couscous', 'bulgur', 'quinoa', 'puderzucker', 'gelatine', 'speisestaerke'],
  gewuerz: ['oel', 'olivenoel', 'sonnenblumenoel', 'rapsoel', 'essig', 'salz', 'pfeffer', 'gewuerz', 'paprikapulver', 'curry', 'ketchup', 'mayo', 'mayonnaise', 'senf', 'sosse', 'sauce', 'pesto', 'tomatensosse', 'sojasosse', 'dressing', 'remoulade', 'zimt', 'oregano'],
  fruehstueck: ['marmelade', 'konfituere', 'honig', 'nutella', 'nuss nougat', 'erdnussbutter', 'aufstrich', 'sirup'],
  suess: ['schokolade', 'schoko', 'chips', 'keks', 'kekse', 'gummibaer', 'bonbon', 'riegel', 'nuesse', 'nuss', 'erdnuss', 'salzstange', 'popcorn', 'waffel', 'praline', 'suessigkeit', 'cracker', 'flips', 'lakritz', 'naschen', 'naschzeug', 'snack', 'snacks', 'suesses', 'knabberzeug', 'knabbern', 'gebaeck'],
  kaffee: ['kaffee', 'espresso', 'kaffeebohne', 'kapsel', 'pads', 'tee', 'kakao', 'cappuccino'],
  getraenke: ['wasser', 'mineralwasser', 'sprudel', 'saft', 'orangensaft', 'apfelsaft', 'schorle', 'cola', 'limo', 'limonade', 'fanta', 'sprite', 'bier', 'radler', 'wein', 'sekt', 'prosecco', 'energy', 'eistee', 'smoothie', 'schnaps', 'likoer', 'gin', 'whisky', 'vodka', 'getraenk'],
  tk: ['tiefkuehl', 'tk', 'pizza', 'pommes', 'eis', 'eiscreme', 'fischstaebchen', 'tk gemuese', 'rahmspinat', 'kroketten', 'baguette tk', 'eiswuerfel'],
  drogerie: ['zahnpasta', 'zahncreme', 'zahnbuerste', 'zahnseide', 'shampoo', 'spuelung', 'duschgel', 'seife', 'deo', 'deodorant', 'creme', 'bodylotion', 'rasierer', 'rasierschaum', 'windel', 'feuchttuch', 'tampon', 'binde', 'slipeinlage', 'wattepad', 'wattestaebchen', 'sonnencreme', 'pflaster', 'haargel', 'nagellack', 'kondom', 'tabletten', 'vitamin'],
  haushalt: ['klopapier', 'toilettenpapier', 'kuechenrolle', 'kuechenpapier', 'taschentuch', 'taschentuecher', 'spuelmittel', 'spueli', 'waschmittel', 'weichspueler', 'tab', 'tabs', 'spuelmaschinentab', 'muellbeutel', 'muelltuete', 'reiniger', 'allzweckreiniger', 'schwamm', 'alufolie', 'frischhaltefolie', 'backpapier', 'gefrierbeutel', 'batterie', 'gluehbirne', 'kerze', 'servietten', 'entkalker', 'wc', 'glasreiniger', 'lappen'],
  tier: ['katzenfutter', 'hundefutter', 'katzenstreu', 'leckerli', 'tierfutter', 'vogelfutter'],
};

// Index: Grundform -> Kategorie
const INDEX: [string, string][] = [];
for (const [cat, list] of Object.entries(WORDS)) for (const w of list) INDEX.push([w, cat]);
// Längere Begriffe zuerst, damit "erdnussbutter" vor "butter" greift
INDEX.sort((a, b) => b[0].length - a[0].length);

export function categorize(name: string): Category {
  const n = normalize(name);
  const tokens = n.split(' ');
  // 1. ganzer Begriff, 2. Grundwort am Ende (deutsche Komposita), 3. Wortanfang
  for (const [w, cat] of INDEX) {
    if (n === w || n.endsWith(' ' + w)) return byId(cat);
  }
  const last = tokens[tokens.length - 1] ?? '';
  for (const [w, cat] of INDEX) {
    if (w.length >= 3 && !w.includes(' ') && (last === w || last.endsWith(w) || last.endsWith(w + 'n') || last.endsWith(w + 's') || last.endsWith(w + 'e') || last.endsWith(w + 'en'))) return byId(cat);
  }
  for (const [w, cat] of INDEX) {
    if (w.length >= 4 && !w.includes(' ') && tokens.some((t) => t.startsWith(w))) return byId(cat);
  }
  return byId('sonst');
}

// Wörter, die nur zusammen mit einem anderen Wort einen Artikel ergeben ("Kaffee Pads", "Passierte Tomaten")
const NOT_ALONE = new Set(['passierte', 'pads', 'kapsel', 'kapseln', 'tab', 'tabs', 'filet', 'laugen', 'dose', 'konserve', 'tk', 'fertig', 'schwein', 'rind', 'gewuerz', 'pulver']);

/** Ist das einzelne Wort selbst ein bekannter Artikel (nicht nur ein Beiwort wie "Bio" oder "frische")? */
export function isItemWord(word: string): boolean {
  const w = normalize(word);
  if (!w || w.includes(' ') || NOT_ALONE.has(w)) return false;
  for (const [k] of INDEX) {
    if (k.includes(' ') || k.length < 3) continue;
    if (w === k || w === k + 'n' || w === k + 's' || w === k + 'e' || w === k + 'en' || (k.length >= 4 && w.endsWith(k))) return true;
  }
  return w === 'ei' || w === 'eier';
}

export function byId(id: string): Category {
  return CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
}

export function categoryOrder(id: string): number {
  const i = CATEGORIES.findIndex((c) => c.id === id);
  return i < 0 ? 99 : i;
}

/** Häufige Artikel als Vorschläge, wenn der Haushalt noch keine eigene Historie hat. */
export const STARTER = ['Milch', 'Brot', 'Eier', 'Butter', 'Bananen', 'Äpfel', 'Tomaten', 'Käse', 'Joghurt', 'Kaffee', 'Nudeln', 'Wasser', 'Klopapier', 'Zwiebeln', 'Kartoffeln', 'Hackfleisch'];

/** Begriffe für die Autovervollständigung. */
export const SUGGEST_WORDS: string[] = [
  ...new Set([
    ...STARTER,
    'Gurke', 'Paprika', 'Salat', 'Karotten', 'Brokkoli', 'Zucchini', 'Champignons', 'Knoblauch', 'Zitronen', 'Orangen', 'Trauben', 'Erdbeeren', 'Avocado',
    'Brötchen', 'Toast', 'Baguette', 'Croissants', 'Sahne', 'Quark', 'Frischkäse', 'Mozzarella', 'Schmand', 'Hafermilch',
    'Hähnchenbrust', 'Schnitzel', 'Bratwurst', 'Würstchen', 'Schinken', 'Salami', 'Lachs', 'Thunfisch',
    'Reis', 'Mehl', 'Zucker', 'Passierte Tomaten', 'Linsen', 'Haferflocken', 'Müsli', 'Olivenöl', 'Salz', 'Pfeffer', 'Ketchup', 'Senf', 'Mayonnaise', 'Pesto',
    'Marmelade', 'Honig', 'Nutella', 'Schokolade', 'Chips', 'Kekse', 'Gummibärchen', 'Tee', 'Kakao',
    'Mineralwasser', 'Orangensaft', 'Apfelsaft', 'Cola', 'Bier', 'Wein',
    'Pizza', 'Pommes', 'Eis', 'Fischstäbchen',
    'Zahnpasta', 'Shampoo', 'Duschgel', 'Deo', 'Küchenrolle', 'Taschentücher', 'Spülmittel', 'Waschmittel', 'Spülmaschinentabs', 'Müllbeutel', 'Backpapier', 'Katzenfutter', 'Hundefutter',
  ]),
];

// Passendes Bild für einzelne Artikel (sonst das Bild der Warengruppe)
const ITEM_EMOJI: [string, string][] = ([
  ['milch', '🥛'], ['hafermilch', '🥛'], ['butter', '🧈'], ['erdnussbutter', '🥜'], ['kaese', '🧀'], ['frischkaese', '🧀'], ['joghurt', '🥛'], ['sahne', '🥛'],
  ['ei', '🥚'], ['eier', '🥚'], ['brot', '🍞'], ['toast', '🍞'], ['broetchen', '🥐'], ['croissant', '🥐'], ['brezel', '🥨'], ['breze', '🥨'], ['baguette', '🥖'], ['kuchen', '🍰'],
  ['banane', '🍌'], ['apfel', '🍎'], ['aepfel', '🍎'], ['birne', '🍐'], ['orange', '🍊'], ['mandarine', '🍊'], ['clementine', '🍊'], ['zitrone', '🍋'], ['limette', '🍋'], ['traube', '🍇'], ['erdbeere', '🍓'], ['kirsche', '🍒'], ['pfirsich', '🍑'], ['kiwi', '🥝'], ['mango', '🥭'], ['ananas', '🍍'], ['melone', '🍉'], ['beere', '🫐'],
  ['tomate', '🍅'], ['gurke', '🥒'], ['paprika', '🫑'], ['zwiebel', '🧅'], ['knoblauch', '🧄'], ['karotte', '🥕'], ['moehre', '🥕'], ['salat', '🥬'], ['spinat', '🥬'], ['brokkoli', '🥦'], ['kartoffel', '🥔'], ['avocado', '🥑'], ['mais', '🌽'], ['pilz', '🍄'], ['champignon', '🍄'], ['aubergine', '🍆'],
  ['hackfleisch', '🥩'], ['steak', '🥩'], ['schnitzel', '🥩'], ['haehnchen', '🍗'], ['huhn', '🍗'], ['pute', '🍗'], ['wurst', '🌭'], ['wuerstchen', '🌭'], ['speck', '🥓'], ['schinken', '🥓'], ['fisch', '🐟'], ['lachs', '🐟'], ['thunfisch', '🐟'], ['garnele', '🦐'],
  ['nudel', '🍝'], ['nudeln', '🍝'], ['spaghetti', '🍝'], ['reis', '🍚'], ['mehl', '🌾'], ['zucker', '🍬'], ['salz', '🧂'], ['honig', '🍯'], ['marmelade', '🍓'], ['nutella', '🍫'],
  ['schokolade', '🍫'], ['keks', '🍪'], ['kekse', '🍪'], ['chips', '🥔'], ['popcorn', '🍿'], ['bonbon', '🍬'], ['gummibaer', '🍬'], ['nuss', '🥜'], ['nuesse', '🥜'],
  ['kaffee', '☕'], ['tee', '🍵'], ['kakao', '☕'], ['wasser', '💧'], ['saft', '🧃'], ['bier', '🍺'], ['wein', '🍷'], ['sekt', '🍾'], ['cola', '🥤'], ['limo', '🥤'],
  ['pizza', '🍕'], ['pommes', '🍟'], ['eis', '🍦'],
  ['klopapier', '🧻'], ['toilettenpapier', '🧻'], ['kuechenrolle', '🧻'], ['taschentuecher', '🤧'], ['seife', '🧼'], ['zahnpasta', '🪥'], ['zahnbuerste', '🪥'], ['schwamm', '🧽'], ['kerze', '🕯️'], ['batterie', '🔋'], ['windel', '👶'],
  ['katzenfutter', '🐱'], ['katzenstreu', '🐱'], ['hundefutter', '🐶'],
] as [string, string][]).sort((a, b) => b[0].length - a[0].length);

export function emojiFor(name: string): string {
  const n = normalize(name);
  const last = n.split(' ').pop() ?? '';
  for (const [w, e] of ITEM_EMOJI) if (n === w || last === w) return e;
  for (const [w, e] of ITEM_EMOJI) {
    if (w.length < 3) continue;
    if ([w, w + 'n', w + 's', w + 'e', w + 'en'].some((f) => last.endsWith(f))) return e;
  }
  return categorize(name).emoji;
}
