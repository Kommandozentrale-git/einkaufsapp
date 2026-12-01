// Zerlegt gesprochene oder getippte Sätze in einzelne Einkaufsartikel mit Menge und Einheit.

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
    .replace(/[.;!?\n]+/g, ',')
    .split(/,|\s+(?:und|sowie|außerdem|plus|dazu|noch dazu)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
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
    .filter((x): x is ParsedItem => x !== null);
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
