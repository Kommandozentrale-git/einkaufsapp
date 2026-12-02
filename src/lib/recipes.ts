// Rezept → Zutaten: bekannte Gerichte, Mengen für 4 Personen. Läuft ohne Internet und ohne KI.
import type { Unit } from './parser';
import { normalize } from './savings';

export interface Ingredient { name: string; qty: number; unit: Unit; /** meist im Haus (Salz, Öl …): standardmäßig nicht angehakt */ pantry?: boolean }
export interface Recipe { id: string; name: string; aliases: string[]; items: Ingredient[] }

const I = (name: string, qty: number, unit: Unit, pantry = false): Ingredient => ({ name, qty, unit, pantry });

export const RECIPES: Recipe[] = [
  { id: 'lasagne', name: 'Lasagne', aliases: ['lasagne', 'lasagna'], items: [I('Lasagneplatten', 250, 'g'), I('Hackfleisch', 500, 'g'), I('Passierte Tomaten', 1, 'Pck'), I('Zwiebeln', 2, 'Stk'), I('Knoblauch', 1, 'Stk'), I('Milch', 0.5, 'l'), I('Butter', 50, 'g'), I('Mehl', 50, 'g', true), I('Geriebener Käse', 200, 'g'), I('Tomatenmark', 1, 'Stk', true), I('Olivenöl', 1, 'Fl', true)] },
  { id: 'bolognese', name: 'Spaghetti Bolognese', aliases: ['spaghetti bolognese', 'bolognese', 'nudeln mit hackfleischsosse', 'spaghetti mit hackfleischsosse'], items: [I('Spaghetti', 500, 'g'), I('Hackfleisch', 500, 'g'), I('Passierte Tomaten', 1, 'Pck'), I('Zwiebeln', 2, 'Stk'), I('Karotten', 2, 'Stk'), I('Knoblauch', 1, 'Stk'), I('Parmesan', 1, 'Stk'), I('Tomatenmark', 1, 'Stk', true), I('Olivenöl', 1, 'Fl', true)] },
  { id: 'carbonara', name: 'Spaghetti Carbonara', aliases: ['carbonara', 'spaghetti carbonara'], items: [I('Spaghetti', 500, 'g'), I('Speck', 200, 'g'), I('Eier', 4, 'Stk'), I('Parmesan', 1, 'Stk'), I('Pfeffer', 1, 'Stk', true)] },
  { id: 'gulasch', name: 'Gulasch', aliases: ['gulasch mit nudeln', 'gulasch kochen', 'rindergulasch'], items: [I('Gulasch', 1, 'kg'), I('Zwiebeln', 4, 'Stk'), I('Paprika', 2, 'Stk'), I('Tomatenmark', 1, 'Stk', true), I('Paprikapulver', 1, 'Stk', true), I('Nudeln', 500, 'g'), I('Öl', 1, 'Fl', true)] },
  { id: 'chili', name: 'Chili con Carne', aliases: ['chili con carne', 'chili'], items: [I('Hackfleisch', 500, 'g'), I('Kidneybohnen', 1, 'Dose'), I('Mais', 1, 'Dose'), I('Gehackte Tomaten', 2, 'Dose'), I('Zwiebeln', 2, 'Stk'), I('Paprika', 1, 'Stk'), I('Reis', 500, 'g'), I('Chilipulver', 1, 'Stk', true)] },
  { id: 'pfannkuchen', name: 'Pfannkuchen', aliases: ['pfannkuchen', 'eierkuchen', 'pfannkuchen backen', 'crepes'], items: [I('Mehl', 250, 'g', true), I('Milch', 0.5, 'l'), I('Eier', 4, 'Stk'), I('Zucker', 1, 'Pck', true), I('Butter', 50, 'g'), I('Apfelmus', 1, 'Glas')] },
  { id: 'pizza', name: 'Pizza selbst gemacht', aliases: ['pizza selbst gemacht', 'pizza backen', 'pizza selber machen', 'pizzateig'], items: [I('Mehl', 500, 'g', true), I('Hefe', 1, 'Pck'), I('Passierte Tomaten', 1, 'Pck'), I('Mozzarella', 2, 'Stk'), I('Salami', 1, 'Pck'), I('Paprika', 1, 'Stk'), I('Champignons', 250, 'g'), I('Olivenöl', 1, 'Fl', true)] },
  { id: 'schnitzel', name: 'Schnitzel mit Pommes', aliases: ['schnitzel mit pommes', 'schnitzel pommes', 'schnitzel'], items: [I('Schweineschnitzel', 4, 'Stk'), I('Paniermehl', 1, 'Pck'), I('Eier', 2, 'Stk'), I('Mehl', 100, 'g', true), I('Pommes', 1, 'kg'), I('Zitrone', 1, 'Stk'), I('Öl', 1, 'Fl', true)] },
  { id: 'kaesespaetzle', name: 'Käsespätzle', aliases: ['kaesespaetzle', 'kaese spaetzle'], items: [I('Spätzle', 500, 'g'), I('Bergkäse', 300, 'g'), I('Zwiebeln', 3, 'Stk'), I('Butter', 50, 'g'), I('Schnittlauch', 1, 'Bund')] },
  { id: 'kartoffelsalat', name: 'Kartoffelsalat', aliases: ['kartoffelsalat'], items: [I('Kartoffeln', 1.5, 'kg'), I('Zwiebeln', 1, 'Stk'), I('Gewürzgurken', 1, 'Glas'), I('Gemüsebrühe', 1, 'Pck', true), I('Essig', 1, 'Fl', true), I('Öl', 1, 'Fl', true), I('Schnittlauch', 1, 'Bund')] },
  { id: 'gemuesesuppe', name: 'Gemüsesuppe', aliases: ['gemuesesuppe', 'eintopf', 'gemueseeintopf'], items: [I('Kartoffeln', 500, 'g'), I('Karotten', 4, 'Stk'), I('Lauch', 1, 'Stk'), I('Sellerie', 1, 'Stk'), I('Zwiebeln', 1, 'Stk'), I('Gemüsebrühe', 1, 'Pck', true), I('Wiener Würstchen', 1, 'Pck')] },
  { id: 'currywurst', name: 'Currywurst mit Pommes', aliases: ['currywurst', 'currywurst mit pommes'], items: [I('Bratwurst', 4, 'Stk'), I('Pommes', 1, 'kg'), I('Ketchup', 1, 'Fl'), I('Currypulver', 1, 'Stk', true)] },
  { id: 'burger', name: 'Burger', aliases: ['burger', 'hamburger', 'burger selbst gemacht'], items: [I('Burgerbrötchen', 1, 'Pck'), I('Hackfleisch', 600, 'g'), I('Cheddar', 1, 'Pck'), I('Tomaten', 2, 'Stk'), I('Eisbergsalat', 1, 'Stk'), I('Zwiebeln', 1, 'Stk'), I('Gewürzgurken', 1, 'Glas'), I('Ketchup', 1, 'Fl', true)] },
  { id: 'tacos', name: 'Tacos / Wraps', aliases: ['tacos', 'wraps', 'tortillas', 'fajitas'], items: [I('Tortillas', 1, 'Pck'), I('Hackfleisch', 500, 'g'), I('Paprika', 2, 'Stk'), I('Mais', 1, 'Dose'), I('Eisbergsalat', 1, 'Stk'), I('Geriebener Käse', 200, 'g'), I('Schmand', 1, 'Becher'), I('Salsa', 1, 'Glas')] },
  { id: 'fruehstueck', name: 'Frühstück', aliases: ['fruehstueck', 'sonntagsfruehstueck', 'brunch'], items: [I('Brötchen', 8, 'Stk'), I('Butter', 1, 'Stk'), I('Marmelade', 1, 'Glas'), I('Käse', 1, 'Pck'), I('Wurst', 1, 'Pck'), I('Eier', 6, 'Stk'), I('Orangensaft', 1, 'l'), I('Kaffee', 1, 'Pck', true)] },
  { id: 'grillen', name: 'Grillen', aliases: ['grillen', 'grillabend', 'bbq'], items: [I('Bratwurst', 8, 'Stk'), I('Grillfleisch', 1, 'kg'), I('Baguette', 2, 'Stk'), I('Kräuterbutter', 1, 'Stk'), I('Kartoffelsalat', 1, 'Stk'), I('Ketchup', 1, 'Fl'), I('Senf', 1, 'Glas'), I('Grillkohle', 1, 'Pck')] },
  { id: 'raclette', name: 'Raclette', aliases: ['raclette'], items: [I('Raclettekäse', 800, 'g'), I('Kartoffeln', 1.5, 'kg'), I('Schinken', 200, 'g'), I('Champignons', 250, 'g'), I('Paprika', 2, 'Stk'), I('Mais', 1, 'Dose'), I('Gewürzgurken', 1, 'Glas'), I('Baguette', 1, 'Stk')] },
  { id: 'kuchen', name: 'Rührkuchen', aliases: ['ruehrkuchen', 'kuchen backen', 'marmorkuchen'], items: [I('Mehl', 500, 'g', true), I('Zucker', 250, 'g', true), I('Butter', 250, 'g'), I('Eier', 4, 'Stk'), I('Milch', 0.25, 'l'), I('Backpulver', 1, 'Pck', true), I('Kakao', 1, 'Pck')] },
];

export interface RecipeHit { recipe: Recipe; persons: number; explicit: boolean }

/** Erkennt „Lasagne“, „Lasagne für 6“, „Rezept Chili“, „Zutaten für Pfannkuchen“. explicit = eindeutig als Rezept gemeint. */
export function recipeFor(text: string): RecipeHit | null {
  if (/[,;]|\bund\b/.test(text)) return null;
  let t = normalize(text).trim();
  if (!t) return null;
  let explicit = false;
  const pre = t.match(/^(rezept|zutaten fuer|zutaten|kochen|wir kochen|ich koche)\s+(.*)$/);
  if (pre) { t = pre[2]; explicit = true; }
  let persons = 4;
  const fuer = t.match(/^(.*?)\s+fuer\s+(\d{1,2}|zwei|drei|vier|fuenf|sechs|acht|zehn)(\s+personen|\s+leute)?$/);
  const words: Record<string, number> = { zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6, acht: 8, zehn: 10 };
  if (fuer) { t = fuer[1]; persons = words[fuer[2]] ?? parseInt(fuer[2], 10); explicit = true; }
  t = t.replace(/\s+kochen$/, '');
  const recipe = RECIPES.find((r) => r.aliases.includes(t) || normalize(r.name) === t);
  if (!recipe || persons < 1 || persons > 30) return null;
  return { recipe, persons, explicit };
}

/** Mengen auf die Personenzahl umrechnen (Packungen bleiben ganze Packungen). */
export function scaleIngredients(r: Recipe, persons: number): Ingredient[] {
  const f = persons / 4;
  return r.items.map((i) => {
    if (i.pantry) return i;
    const whole = ['Pck', 'Dose', 'Glas', 'Fl', 'Becher', 'Bund', 'Stk', 'Beutel', 'Kasten', 'Rolle', 'Tafel', 'Netz'].includes(i.unit);
    const q = whole ? Math.max(1, Math.round(i.qty * f)) : Math.round(i.qty * f * 100) / 100;
    return { ...i, qty: q };
  });
}
