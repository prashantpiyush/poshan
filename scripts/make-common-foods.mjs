// Builds src/data/commonFoods.json from USDA FoodData Central, "SR Legacy" (public domain, CC0).
// Download the JSON from https://fdc.nal.usda.gov/download-datasets, then: node scripts/make-common-foods.mjs <file.json>
// Numbers are copied, never typed. Only names, search words and the choice of portion are written here.
import { readFileSync, writeFileSync } from 'node:fs';
const F = 'Fruits', D = 'Dry fruits & nuts';
// [id, name, other search words, USDA food (ID or exact description), portion text or null, pieces per serving, name of a piece]
const LIST = [
  [F, 'banana', 'Banana (Kela)', '', 173944, 'medium', 1, 'banana'], [F, 'apple', 'Apple (Seb)', 'saib', 171688, 'medium', 1, 'apple'], [F, 'mango', 'Mango (Aam)', '', 169910, 'fruit without refuse', 1, 'mango'],
  [F, 'orange', 'Orange (Santra)', 'narangi malta', 169097, 'fruit (2-5/8', 1, 'orange'], [F, 'mandarin', 'Mandarin (Kinnow)', 'tangerine santra', 169105, 'medium', 1, 'mandarin'], [F, 'grapes', 'Grapes (Angoor)', 'angur', 'Grapes, red or green (European type, such as Thompson seedless), raw', null],
  [F, 'papaya', 'Papaya (Papita)', '', 169926, null], [F, 'guava', 'Guava (Amrood)', 'amrud peru', 173044, 'fruit, without refuse', 1, 'guava'], [F, 'pomegranate', 'Pomegranate seeds (Anaar)', 'anar', 169134, null],
  [F, 'watermelon', 'Watermelon (Tarbooz)', 'tarbuj', 167765, null], [F, 'muskmelon', 'Muskmelon (Kharbooja)', 'cantaloupe kharbuja', 169092, null], [F, 'pineapple', 'Pineapple (Ananas)', '', 169124, null],
  [F, 'pear', 'Pear (Nashpati)', '', 169118, 'medium', 1, 'pear'], [F, 'peach', 'Peach (Aadoo)', 'aadu', 169928, 'medium', 1, 'peach'], [F, 'plum', 'Plum (Aloo bukhara)', '', 169949, 'fruit', 1, 'plum'],
  [F, 'kiwi', 'Kiwi', 'kiwifruit', 168153, 'fruit', 1, 'kiwi'], [F, 'strawberry', 'Strawberries', 'strawberry', 167762, 'medium', 5, 'strawberry'], [F, 'blueberry', 'Blueberries', 'blueberry', 171711, null], [F, 'raspberry', 'Raspberries', 'raspberry', 167755, null], [F, 'blackberry', 'Blackberries', 'blackberry', 173946, null],
  [F, 'cherry', 'Cherries', 'cherry', 171719, 'cherry', 10, 'cherry'], [F, 'litchi', 'Litchi', 'lychee', 169086, 'fruit', 5, 'litchi'], [F, 'jackfruit', 'Jackfruit, ripe (Kathal)', '', 174687, null], [F, 'custard-apple', 'Custard apple (Sitaphal)', 'sharifa sugar apple', 168175, 'fruit', 1, 'custard apple'],
  [F, 'chikoo', 'Chikoo (Sapota)', 'chiku sapodilla cheeku', 167759, 'sapodilla', 1, 'chikoo'], [F, 'fig-fresh', 'Fig, fresh (Anjeer)', 'anjir', 173021, 'medium', 1, 'fig'], [F, 'jamun', 'Jamun (Java plum)', 'black plum', 168150, 'fruit', 10, 'jamun'], [F, 'ber', 'Ber (Jujube)', 'bor', 168151, null],
  [F, 'mulberry', 'Mulberries (Shahtoot)', 'mulberry', 169913, 'fruit', 10, 'mulberry'], [F, 'starfruit', 'Star fruit (Kamrakh)', 'carambola', 171715, 'medium', 1, 'star fruit'], [F, 'passionfruit', 'Passion fruit', '', 169108, 'fruit', 1, 'passion fruit'], [F, 'grapefruit', 'Grapefruit', 'chakotra', 173033, null],
  [F, 'apricot-fresh', 'Apricot, fresh (Khubani)', 'khumani', 171697, 'apricot', 1, 'apricot'], [F, 'avocado', 'Avocado (Makhanphal)', '', 171705, 'avocado', 1, 'avocado'], [F, 'lemon', 'Lemon (Nimbu)', '', 167746, 'fruit (2-1/8', 1, 'lemon'], [F, 'coconut-fresh', 'Coconut, fresh (Nariyal)', '', 170169, 'piece', 1, 'piece'],
  [D, 'almonds', 'Almonds (Badam)', '', 170567, 'almond', 10, 'almond'], [D, 'cashews', 'Cashews (Kaju)', 'cashewnut', 170162, null], [D, 'walnuts', 'Walnuts (Akhrot)', '', 170187, null], [D, 'pistachios', 'Pistachios (Pista)', '', 170184, 'kernel', 20, 'pistachio'],
  [D, 'raisins', 'Raisins (Kishmish)', 'munakka', 168165, null], [D, 'dates', 'Dates (Khajoor)', 'khajur', 171726, 'date', 2, 'date'], [D, 'dates-medjool', 'Dates, medjool (Khajoor)', 'khajur', 168191, 'date', 1, 'date'], [D, 'fig-dried', 'Dried figs (Anjeer)', 'anjir', 'Figs, dried, uncooked', 'fig', 2, 'fig'],
  [D, 'apricot-dried', 'Dried apricots (Khubani)', 'khumani', 'Apricots, dried, sulfured, uncooked', 'half', 5, 'piece'], [D, 'prunes', 'Prunes', 'dried plum aloo bukhara', 'Plums, dried (prunes), uncooked', 'prune', 3, 'prune'], [D, 'peanuts', 'Peanuts, raw (Moongphali)', 'mungfali groundnut', 172430, null], [D, 'peanuts-roasted', 'Peanuts, roasted (Moongphali)', 'mungfali groundnut unsalted', 173806, null],
  [D, 'hazelnuts', 'Hazelnuts', '', 170581, 'nuts', 10, 'hazelnut'], [D, 'pecans', 'Pecans', '', 170182, null], [D, 'macadamia', 'Macadamia nuts', '', 170178, null], [D, 'brazil-nuts', 'Brazil nuts', '', 170569, 'kernel', 2, 'nut'], [D, 'pine-nuts', 'Pine nuts (Chilgoza)', '', 170591, null],
  [D, 'makhana', 'Makhana (Lotus seeds)', 'foxnut phool', 170149, null], [D, 'coconut-dried', 'Dried coconut (Copra)', 'khopra nariyal', 'Nuts, coconut meat, dried (desiccated), not sweetened', null], [D, 'pumpkin-seeds', 'Pumpkin seeds', 'kaddu', 170556, null], [D, 'sunflower-seeds', 'Sunflower seeds', 'surajmukhi', 170562, null], [D, 'chia-seeds', 'Chia seeds', '', 170554, null], [D, 'flax-seeds', 'Flax seeds (Alsi)', '', 169414, null], [D, 'melon-seeds', 'Melon seeds (Magaz)', 'watermelon', 169407, null], [D, 'sesame-seeds', 'Sesame seeds (Til)', '', 170150, null],
];
const NUMBERS = { calories: '208', protein: '203', carbs: '205', sugar: '269', fat: '204', saturatedFat: '606', transFat: '605', fibre: '291', sodium: '307' };
const data = Object.values(JSON.parse(readFileSync(process.argv[2], 'utf8')))[0], out = [];
for (const [category, id, name, words, ref, portion, count, piece] of LIST) {
  const f = data.find((x) => (typeof ref === 'number' ? x.fdcId === ref : x.description === ref));
  if (!f) throw new Error(`${name}: ${ref} not found`);
  const n = {};
  for (const [k, no] of Object.entries(NUMBERS)) { const v = f.foodNutrients.find((x) => x.nutrient.number === no)?.amount; if (v !== undefined) n[k] = Math.round(v * 1000) / 1000; }
  const p = portion && f.foodPortions.find((x) => x.modifier?.startsWith(portion));
  if (portion && !p) throw new Error(`${name}: no portion "${portion}" in ${f.foodPortions.map((x) => x.modifier)}`);
  out.push({ id, name, words, category, fdcId: f.fdcId, usda: f.description, ...(p && { count, piece, weightG: Math.round((p.gramWeight / p.amount) * count * 10) / 10 }), per100g: n });
}
writeFileSync(new URL('../src/data/commonFoods.json', import.meta.url), '[\n' + out.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n');
console.log(`${out.length} foods`);
