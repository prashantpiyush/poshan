/** Fruits and dry fruits that come with the app. They are not in the database: editing one saves the user's own version under the same ID, which then replaces it. */
import data from '../data/commonFoods.json';
import type { FoodWithNutrition, Nutrients, Serving } from './types';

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
const rows = data as Row[];
export const COMMON_FOODS = rows.map(toFood);
const WORDS = new Map(rows.map((r) => [PREFIX + r.id, r.words]));
/** Other names people search for. They still work after the food has been edited. */
export const searchWords = (id: string) => WORDS.get(id) ?? '';
/** The built-in foods that the user has not replaced with their own version. */
export const commonBeside = (saved: { id: string }[]) => { const own = new Set(saved.map((f) => f.id)); return COMMON_FOODS.filter((f) => !own.has(f.id)); };
