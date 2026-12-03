// Zerlegt gesprochene oder getippte Sätze in einzelne Einkaufsartikel mit Menge und Einheit.
import { isItemWord } from './categories';
import { normalize } from './savings';

export type Unit = 'Stk' | 'Pck' | 'kg' | 'g' | 'l' | 'ml' | 'Fl' | 'Dose' | 'Glas' | 'Becher' | 'Beutel' | 'Bund' | 'Kasten' | 'Rolle' | 'Tafel' | 'Netz';

export const UNITS: Unit[] = ['Stk', 'Pck', 'kg', 'g', 'l', 'ml', 'Fl', 'Dose', 'Glas', 'Becher', 'Beutel', 'Bund', 'Kasten', 'Rolle', 'Tafel', 'Netz'];

export interface ParsedItem {
  name: string;
  qty: number;
  unit: Unit;
}

const NUMBER_WORDS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eins: 1,
  zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8,
  neun: 9, zehn: 10, elf: 11, zwölf: 12, zwanzig: 20, dreißig: 30, fünfzig: 50, hundert: 100,
  halbe: 0.5, halben: 0.5, halbes: 0.5, halber: 0.5, halb: 0.5,
  anderthalb: 1.5, eineinhalb: 1.5, paar: 2, dutzend: 12,
};

const UNIT_WORDS: Record<string, Unit> = {
  stück: 'Stk', stk: 'Stk', mal: 'Stk',
  packung: 'Pck', packungen: 'Pck', pack: 'Pck', packs: 'Pck', päckchen: 'Pck', pck: 'Pck', pkg: 'Pck', schachtel: 'Pck', schachteln: 'Pck', tüte: 'Pck', tüten: 'Pck',
  kilo: 'kg', kilos: 'kg', kilogramm: 'kg', kg: 'kg',
  gramm: 'g', g: 'g', gr: 'g',
  liter: 'l', l: 'l', ltr: 'l',
  milliliter: 'ml', ml: 'ml',
  flasche: 'Fl', flaschen: 'Fl', fl: 'Fl',
  dose: 'Dose', dosen: 'Dose', büchse: 'Dose', büchsen: 'Dose',
  glas: 'Glas', gläser: 'Glas',
  becher: 'Becher',
  beutel: 'Beutel', sack: 'Beutel', säcke: 'Beutel',
  bund: 'Bund', bündel: 'Bund',
  kasten: 'Kasten', kästen: 'Kasten', kiste: 'Kasten', kisten: 'Kasten',
  rolle: 'Rolle', rollen: 'Rolle',
  tafel: 'Tafel', tafeln: 'Tafel',
  netz: 'Netz', netze: 'Netz',
};

const FILLER = /^(und|noch|bitte|außerdem|auch|dann|wir|brauchen|brauche|ich|kaufen|kauf|kaufe|mal|etwas|bisschen|von|vom|der|die|das|den|dem|des|an|für|mit|so|ja|ok|okay)$/i;

/** Trennt einen Satz an Kommas, "und", "sowie", "außerdem" usw. */
export function splitPhrases(text: string): string[] {
  return text
    .replace(/(\d),(\d)/g, '$1#$2') // Dezimalkomma ("1,5 Liter") nicht als Trenner werten
    .replace(/[.;!?\n](?!\d)/g, ',')
    .split(/,|\s+(?:und|sowie|außerdem|plus|dazu|noch dazu)\s+/i)
    .map((s) => s.replace(/#/g, ',').trim())
    .flatMap(splitAtNumbers)
    .filter(Boolean);
}

/** Gesprochen kommen oft keine Kommas: "Milch drei Paprika zwei Liter Wasser" -> vor jeder Zahl trennen,
 *  außer die Zahl gehört als Menge ans Ende ("Eier 10 Stück", "Tomaten 500 g"). */
function splitAtNumbers(phrase: string): string[] {
  const t = phrase.replace(/(\d)([a-zA-ZäöüÄÖÜß]+)/g, '$1 $2').split(/\s+/).filter(Boolean);
  const out: string[][] = [[]];
  for (let i = 0; i < t.length; i++) {
    const cur = out[out.length - 1];
    const isNum = parseNumber(t[i]) !== null && !/^(mal)$/i.test(t[i]);
    if (isNum && cur.length > 0 && parseNumber(cur[cur.length - 1]) === null && !FILLER.test(cur[cur.length - 1]) && !(cur[cur.length - 1].toLowerCase() in UNIT_WORDS)) {
      // Rest nach Zahl (und Einheit) enthält noch ein Wort? Dann beginnt hier ein neuer Artikel
      let j = i + 1;
      while (j < t.length && parseNumber(t[j]) !== null) j++;
      if (j < t.length && t[j].toLowerCase() in UNIT_WORDS) j++;
      if (j < t.length && !FILLER.test(t[j])) { out.push([t[i]]); continue; }
    }
    cur.push(t[i]);
  }
  return out.map((x) => x.join(' '));
}

function parseNumber(token: string): number | null {
  const t = token.toLowerCase();
  if (/^\d+([.,]\d+)?$/.test(t)) return parseFloat(t.replace(',', '.'));
  if (t in NUMBER_WORDS) return NUMBER_WORDS[t];
  return null;
}

function capitalize(word: string): string {
  if (!word) return word;
  return word.charAt(0).toLocaleUpperCase('de-DE') + word.slice(1);
}

/** Wandelt eine einzelne Phrase wie "zwei Liter Milch" in einen Artikel um. */
export function parsePhrase(phrase: string): ParsedItem | null {
  // "500g" -> "500 g", "2x" -> "2 x"
  const cleaned = phrase
    .replace(/(\d)([a-zA-ZäöüÄÖÜ]+)/g, '$1 $2')
    .replace(/\b(\d+)\s*x\b/gi, '$1 Stück')
    .replace(/\s+/g, ' ')
    .trim();
  let tokens = cleaned.split(' ');

  // Füllwörter am Anfang entfernen ("und noch zwei Milch")
  while (tokens.length && FILLER.test(tokens[0])) tokens.shift();

  let qty: number | null = null;
  let unit: Unit | null = null;

  // Zahl suchen: am Anfang oder direkt vor einer Einheit
  const n0 = tokens.length ? parseNumber(tokens[0]) : null;
  if (n0 !== null && tokens.length > 1) {
    qty = n0;
    tokens.shift();
    // "ein paar Bananen" = ein paar, keine feste Menge
    if (qty === 1 && tokens.length > 1 && /^paar$/i.test(tokens[0])) tokens.shift();
    // "ein halbes Kilo"
    const n1 = tokens.length ? parseNumber(tokens[0]) : null;
    if (n1 !== null && n1 < 1 && tokens.length > 1) {
      qty = qty === 1 ? n1 : qty * n1;
      tokens.shift();
    }
  }
  if (tokens.length > 1 && tokens[0].toLowerCase() in UNIT_WORDS) {
    unit = UNIT_WORDS[tokens[0].toLowerCase()];
    tokens.shift();
  }
  // Menge am Ende: "Milch zwei Liter" / "Eier 10 Stück"
  if (qty === null && tokens.length >= 2) {
    const last = tokens[tokens.length - 1].toLowerCase();
    const beforeLast = tokens.length >= 3 ? parseNumber(tokens[tokens.length - 2]) : null;
    if (last in UNIT_WORDS && beforeLast !== null) {
      unit = UNIT_WORDS[last];
      qty = beforeLast;
      tokens = tokens.slice(0, -2);
    } else if (parseNumber(last) !== null && !/^(ein|eine|einen)$/i.test(last)) {
      qty = parseNumber(last);
      tokens = tokens.slice(0, -1);
    }
  }

  while (tokens.length && FILLER.test(tokens[0])) tokens.shift();
  while (tokens.length > 1 && FILLER.test(tokens[tokens.length - 1])) tokens.pop();
  const name = tokens.map(capitalize).join(' ').trim();
  if (!name || /^\d+$/.test(name)) return null;

  if (unit === 'g' && qty !== null && qty >= 1000 && qty % 1000 === 0) {
    unit = 'kg';
    qty = qty / 1000;
  }
  if (unit === 'ml' && qty !== null && qty >= 1000 && qty % 1000 === 0) {
    unit = 'l';
    qty = qty / 1000;
  }
  return { name, qty: qty ?? 1, unit: unit ?? 'Stk' };
}

export function parseShoppingText(text: string): ParsedItem[] {
  return splitPhrases(text)
    .map(parsePhrase)
    .filter((x): x is ParsedItem => x !== null)
    .flatMap(splitKnownWords);
}

/** "Milch Brot Eier" ohne Pausenwörter: nur trennen, wenn jedes Wort für sich ein bekannter Artikel ist
 *  (so bleiben "Bio Eier" oder "Passierte Tomaten" zusammen). Die Menge gehört zum ersten Artikel. */
function splitKnownWords(it: ParsedItem): ParsedItem[] {
  const words = it.name.split(' ');
  if (words.length < 2) return [it];
  if (words.every(isItemWord)) return joinSuffixes(words).map((w, i) => (i === 0 ? { ...it, name: w } : { name: w, qty: 1, unit: 'Stk' as Unit }));
  // Gesprochen ohne Pause: „Semmelbrösel Pommes Gewürz Kartoffeln“. Ab drei Wörtern mit mind. zwei bekannten Artikeln
  // endet ein Artikel bei jedem bekannten Wort; Beiwörter davor gehören dazu („Weizen Toast“, „Passierte Tomaten“).
  const known = words.filter(isItemWord).length;
  if (words.length < 3 || known < 2) return [it];
  const segs: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    if (SUFFIX.test(normalize(w)) && !cur.length && segs.length) { segs[segs.length - 1].push(w); continue; }
    cur.push(w);
    if (isItemWord(w)) { segs.push(cur); cur = []; }
  }
  if (cur.length) { if (segs.length) segs[segs.length - 1].push(...cur); else segs.push(cur); }
  if (segs.length < 2) return [it];
  return segs.map((s, i) => (i === 0 ? { ...it, name: s.join(' ') } : { name: s.join(' '), qty: 1, unit: 'Stk' as Unit }));
}

/** „Pommes Gewürz“, „Nudel Soße“: diese Wörter gehören zum Wort davor */
const SUFFIX = /^(gewuerz|gewuerze|sosse|sossen|sauce|pulver|mischung|salat)$/;
function joinSuffixes(words: string[]): string[] {
  const out: string[] = [];
  for (const w of words) {
    if (out.length && SUFFIX.test(normalize(w))) out[out.length - 1] += ' ' + w;
    else out.push(w);
  }
  return out;
}

export function formatQty(qty: number, unit: Unit): string {
  const q = Number.isInteger(qty) ? String(qty) : qty.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  return `${q} ${unit}`;
}

/** Schrittweite für Plus/Minus je Einheit. */
export function qtyStep(unit: Unit): number {
  if (unit === 'g' || unit === 'ml') return 100;
  if (unit === 'kg' || unit === 'l') return 0.5;
  return 1;
}
