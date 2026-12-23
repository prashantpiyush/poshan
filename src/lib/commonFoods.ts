/** Dishes, fruits and dry fruits that come with the app. They are not in the database: editing one saves the user's own version under the same ID, which then replaces it. */
import dishData from '../data/commonDishes.json';
import data from '../data/commonFoods.json';
import ingredientData from '../data/commonIngredients.json';
import type { FoodWithNutrition, Nutrients, Serving, Unit } from './types';

interface Row { id: string; name: string; words: string; category: string; count?: number; piece?: string; weightG?: number; per100g: Nutrients }
const PREFIX = 'common:';
export const isCommon = (id: string) => id.startsWith(PREFIX);

function toFood(r: Row): FoodWithNutrition {
  // Without a usual piece, only the suggested amount is ours: 100 g of fruit, 30 g of nuts, 10 g of seeds.
  const grams = r.category === 'Fruits' ? 100 : r.id.endsWith('-seeds') ? 10 : 30;
  const serving: Serving = r.piece ? { size: r.count, unit: 'piece', pieceName: r.piece, weightG: r.weightG } : { size: grams, unit: 'g', weightG: grams };
  return {
    id: PREFIX + r.id, name: r.name, category: r.category, measurementType: r.piece ? 'countable' : 'solid', preferredUnit: !r.piece ? 'g' : r.count === 1 ? 'piece' : 'serving',
    serving, nutrition: { per100g: r.per100g }, nutritionSource: 'usda', verified: true, createdAt: '', updatedAt: '',
  };
}
/** Values are for the whole usual portion, so that correcting them means "per glass" or "per plate". */
interface Dish { id: string; name: string; words: string; category: string; count: number; piece: string; weightG?: number; volumeMl?: number; perServing: Nutrients }
const toDish = (d: Dish): FoodWithNutrition => ({
  id: PREFIX + d.id, name: d.name, category: d.category, measurementType: 'countable', preferredUnit: d.count === 1 ? 'piece' : 'serving',
  serving: { size: d.count, unit: 'piece', pieceName: d.piece, ...(d.weightG && { weightG: d.weightG }), ...(d.volumeMl && { volumeMl: d.volumeMl }) },
  nutrition: { perServing: d.perServing }, nutritionSource: 'estimate', verified: false, createdAt: '', updatedAt: '',
});
const rows = data as Row[], dishes = dishData as Dish[];
export const COMMON_FOODS = [...dishes.map(toDish), ...rows.map(toFood)];
/** Raw basics such as oil, onion or uncooked rice. Offered only when picking ingredients, so that they do not get in the way of logging a meal. */
interface Raw { id: string; name: string; words: string; piece: string; weightG: number; volumeMl?: number; start: string; per100g: Nutrients }
const raws = ingredientData as Raw[];
export const COOKING_INGREDIENTS: FoodWithNutrition[] = raws.map((r) => ({
  id: PREFIX + r.id, name: r.name, category: 'Ingredients', measurementType: r.start === 'ml' ? 'liquid' : r.start === 'piece' ? 'countable' : 'solid', preferredUnit: r.start as Unit,
  serving: { size: 1, unit: 'piece', pieceName: r.piece, weightG: r.weightG, ...(r.volumeMl && { volumeMl: r.volumeMl }) },
  nutrition: { per100g: r.per100g }, nutritionSource: 'usda', verified: true, createdAt: '', updatedAt: '',
}));
/** Straight from the app, not the user's own version, which has been saved and so has a date. */
export const isBuiltIn = (f: { id: string; updatedAt: string }) => isCommon(f.id) && !f.updatedAt;
/** What the food form starts from. Saving built-in or estimated values makes them the user's own. */
export const toEdit = (f: FoodWithNutrition): FoodWithNutrition => (isBuiltIn(f) || f.nutritionSource === 'estimate' ? { ...f, nutritionSource: 'user', verified: true } : f);
const WORDS = new Map([...dishes, ...rows, ...raws].map((r) => [PREFIX + r.id, r.words]));
/** Other names people search for. They still work after the food has been edited. */
export const searchWords = (id: string) => WORDS.get(id) ?? '';
/** The built-in foods that the user has not replaced with their own version. */
export const commonBeside = (saved: { id: string }[]) => { const own = new Set(saved.map((f) => f.id)); return COMMON_FOODS.filter((f) => !own.has(f.id)); };
