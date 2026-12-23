import type { DiaryDB } from './db';
import { getDb, write } from './storage';
import { cleanNutrients, cleanProfiles } from '../lib/nutrition';
import { BASES, type DiaryEntry, type Food, type FoodNutrientRow, type FoodWithNutrition, type Meal, type Profiles, type Recipe, type RecipeIngredient, type RecipeWithIngredients, type Settings } from '../lib/types';

export const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
const now = () => new Date().toISOString();

// ---------- foods ----------
export type FoodInput = Omit<FoodWithNutrition, 'id' | 'createdAt' | 'updatedAt'>;

const toProfiles = (rows: FoodNutrientRow[]): Profiles => Object.fromEntries(rows.map((r) => [r.basis, r.nutrients]));
const withNutrition = async (db: DiaryDB, foods: Food[]): Promise<FoodWithNutrition[]> => {
  const by = new Map<string, FoodNutrientRow[]>();
  for (const r of await db.food_nutrients.where('foodId').anyOf(foods.map((f) => f.id)).toArray()) by.set(r.foodId, [...(by.get(r.foodId) ?? []), r]);
  return foods.map((f) => ({ ...f, nutrition: toProfiles(by.get(f.id) ?? []) }));
};
export const listFoods = async () => { const db = getDb(); return withNutrition(db, await db.foods.orderBy('name').toArray()); };
export const getFood = async (id: string) => { const db = getDb(); const f = await db.foods.get(id); return f && (await withNutrition(db, [f]))[0]; };
export const findByBarcode = async (code: string) => { const db = getDb(); const f = await db.foods.where('barcode').equals(code).first(); return f && (await withNutrition(db, [f]))[0]; };

export async function putFoodRows(db: DiaryDB, food: FoodWithNutrition) {
  const { nutrition, ...row } = food;
  await db.foods.put(row);
  const existing = await db.food_nutrients.where('foodId').equals(food.id).toArray();
  const clean = cleanProfiles(nutrition);
  for (const basis of BASES) {
    const old = existing.find((r) => r.basis === basis), n = clean[basis];
    if (n) await db.food_nutrients.put({ id: old?.id ?? `${food.id}:${basis}`, foodId: food.id, basis, nutrients: n, createdAt: old?.createdAt ?? food.updatedAt, updatedAt: food.updatedAt });
    else if (old) await db.food_nutrients.delete(old.id);
  }
}
export async function saveFood(input: FoodInput, id?: string): Promise<string> {
  const foodId = id ?? newId(), t = now();
  await write((db) => db.transaction('rw', db.foods, db.food_nutrients, async () => {
    const old = id ? await db.foods.get(id) : undefined;
    await putFoodRows(db, { ...input, id: foodId, createdAt: old?.createdAt ?? t, updatedAt: t });
  }));
  return foodId;
}
/** Diary entries and recipe ingredients carry their own snapshots, so they are unaffected. */
export const deleteFood = (id: string) => write((db) => db.transaction('rw', db.foods, db.food_nutrients, async () => {
  await db.food_nutrients.where('foodId').equals(id).delete();
  await db.foods.delete(id);
}));

// ---------- diary ----------
export type EntryInput = Omit<DiaryEntry, 'id' | 'createdAt' | 'updatedAt'>;
export const entriesFor = (date: string) => getDb().food_diary.where('date').equals(date).sortBy('createdAt');
export const entriesBetween = (a: string, b: string) => getDb().food_diary.where('date').between(a, b, true, true).toArray();

const cleanEntry = <T extends EntryInput>(e: T): T => ({ ...structuredClone(e), name: e.name.trim(), profiles: cleanProfiles(e.profiles), consumed: cleanNutrients(e.consumed) });

/** Optionally also saves a permanent food or recipe; both succeed or both fail. */
export async function addEntry(input: EntryInput, alsoSaveFood?: FoodInput, alsoSaveRecipe?: { recipe: RecipeInput; ingredients: IngredientInput[] }): Promise<string> {
  const id = newId(), t = now(), foodId = alsoSaveFood ? newId() : input.foodId, recipeId = alsoSaveRecipe ? newId() : input.recipeId;
  await write((db) => db.transaction('rw', [db.food_diary, db.foods, db.food_nutrients, db.recipes, db.recipe_ingredients], async () => {
    if (alsoSaveFood) await putFoodRows(db, { ...alsoSaveFood, id: foodId!, createdAt: t, updatedAt: t });
    if (alsoSaveRecipe) await putRecipeRows(db, alsoSaveRecipe.recipe, alsoSaveRecipe.ingredients, recipeId!, t, t);
    await db.food_diary.put({ ...cleanEntry(input), foodId, ...(recipeId && { recipeId }), id, createdAt: t, updatedAt: t });
  }));
  return id;
}
export const getEntry = (id: string) => getDb().food_diary.get(id);
export const updateEntry = (e: DiaryEntry) => write(async (db) => { await db.food_diary.put({ ...cleanEntry(e), updatedAt: now() }); });
export const deleteEntry = (id: string) => write((db) => db.food_diary.delete(id));
export const restoreEntry = (e: DiaryEntry) => write(async (db) => { await db.food_diary.put(e); });

/** Most recently logged distinct foods and recipes, for one-tap re-logging. */
export async function recentRefs(limit = 12): Promise<string[]> {
  const seen = new Set<string>();
  await getDb().food_diary.orderBy('createdAt').reverse().until(() => seen.size >= limit).each((e) => { const k = e.foodId ?? e.recipeId; if (k) seen.add(k); });
  return [...seen];
}
export async function diaryBounds() {
  const db = getDb();
  const [a, b, count] = await Promise.all([db.food_diary.orderBy('date').first(), db.food_diary.orderBy('date').last(), db.food_diary.count()]);
  return a && b ? { first: a.date, last: b.date, count } : undefined;
}
export const countBetween = (a: string, b: string) => getDb().food_diary.where('date').between(a, b, true, true).count();
export const deleteBetween = (a: string, b: string) => write((db) => db.food_diary.where('date').between(a, b, true, true).delete());

// ---------- recipes ----------
export const listRecipes = async (): Promise<RecipeWithIngredients[]> => {
  const db = getDb(), [rs, ings] = await Promise.all([db.recipes.orderBy('name').toArray(), db.recipe_ingredients.toArray()]);
  return rs.map((r) => ({ ...r, ingredients: ings.filter((i) => i.recipeId === r.id).sort((a, b) => a.position - b.position) }));
};
export type RecipeInput = Omit<Recipe, 'id' | 'createdAt' | 'updatedAt'>;
export type IngredientInput = Omit<RecipeIngredient, 'recipeId' | 'position'>;
async function putRecipeRows(db: DiaryDB, r: RecipeInput, ingredients: IngredientInput[], recipeId: string, createdAt: string, updatedAt: string) {
  await db.recipes.put({ ...r, manualTotals: cleanNutrients(r.manualTotals), id: recipeId, createdAt, updatedAt });
  await db.recipe_ingredients.where('recipeId').equals(recipeId).delete();
  await db.recipe_ingredients.bulkPut(ingredients.map((i, position) => ({ ...i, recipeId, position })));
}
export async function saveRecipe(r: RecipeInput, ingredients: IngredientInput[], id?: string): Promise<string> {
  const recipeId = id ?? newId(), t = now();
  await write((db) => db.transaction('rw', db.recipes, db.recipe_ingredients, async () => {
    const old = id ? await db.recipes.get(id) : undefined;
    await putRecipeRows(db, r, ingredients, recipeId, old?.createdAt ?? t, t);
  }));
  return recipeId;
}
export const deleteRecipe = (id: string) => write((db) => db.transaction('rw', db.recipes, db.recipe_ingredients, async () => {
  await db.recipe_ingredients.where('recipeId').equals(id).delete();
  await db.recipes.delete(id);
}));

// ---------- settings ----------
export const DEFAULT_SETTINGS: Settings = {
  id: 'settings', backupReminderDays: 7, updatedAt: '',
  goals: { calories: 2000, protein: 60, carbs: 275, sugar: 50, addedSugar: 25, fat: 65, saturatedFat: 20, fibre: 30, sodium: 2000 },
};
export const getSettings = async (): Promise<Settings> => (await getDb().user_settings.get('settings')) ?? DEFAULT_SETTINGS;
export const updateSettings = (patch: Partial<Settings>) => write((db) => db.transaction('rw', db.user_settings, async () => {
  const cur = (await db.user_settings.get('settings')) ?? DEFAULT_SETTINGS;
  await db.user_settings.put({ ...cur, ...patch, id: 'settings', updatedAt: now() });
}));
export const isMeal = (m: unknown): m is Meal => typeof m === 'string' && ['breakfast', 'lunch', 'dinner', 'snacks'].includes(m);
