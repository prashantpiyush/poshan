import 'fake-indexeddb/auto';
import { beforeEach, expect, test } from 'vitest';
import { DiaryDB } from '../src/db/db';
import * as repo from '../src/db/repo';
import { getDb, useDatabaseForTests } from '../src/db/storage';
import { matches } from '../src/components/FoodPicker';
import { calcRow, consumedOf, rowFrom, rowsProblem, toIngredients, type Row } from '../src/components/Ingredients';
import { COMMON_FOODS, COOKING_INGREDIENTS } from '../src/lib/commonFoods';
import { amountLabel } from '../src/lib/format';
import { calculate, recipeNutrition } from '../src/lib/nutrition';

let n = 0;
beforeEach(async () => { const db = new DiaryDB(`q${n++}`); await db.open(); useDatabaseForTests(db); });
const raw = (id: string) => COOKING_INGREDIENTS.find((f) => f.id === `common:raw-${id}`)!;
const row = (id: string, qty: string, unit?: Row['unit']): Row => { const r = rowFrom(raw(id)); return { ...r, qty, unit: unit ?? r.unit }; };
const kcal = (r: Row) => { const c = calcRow(r); return c.ok ? c.nutrients.calories! : NaN; };

test('raw ingredients have plausible values, work in every offered measure, and stay out of the general list', () => {
  expect(COOKING_INGREDIENTS.length).toBeGreaterThan(50); expect(new Set([...COMMON_FOODS, ...COOKING_INGREDIENTS].map((f) => f.id)).size).toBe(COMMON_FOODS.length + COOKING_INGREDIENTS.length);
  for (const f of COOKING_INGREDIENTS) {
    const v = f.nutrition.per100g!;
    for (const k of ['calories', 'protein', 'carbs', 'fat'] as const) expect(v[k], `${f.name} ${k}`).toBeTypeOf('number');
    expect(v.protein! + v.carbs! + v.fat!, f.name).toBeLessThanOrEqual(101); expect(v.calories!, f.name).toBeLessThanOrEqual(900);
    for (const u of ['g', 'piece', f.preferredUnit] as const) expect(calculate(f.nutrition, f.serving, 1, u).ok, `${f.name} ${u}`).toBe(true);
    expect(COMMON_FOODS.some((x) => x.id === f.id)).toBe(false);
  }
  for (const [q, id] of [['tel', 'oil'], ['olive oil', 'olive-oil'], ['mustard oil', 'mustard-oil'], ['sarson', 'mustard-oil'], ['pyaz', 'onion'], ['aloo', 'potato'], ['anda', 'egg'], ['dahi', 'curd']]) expect(COOKING_INGREDIENTS.filter((f) => matches(f, q)).map((f) => f.id), q).toContain(`common:raw-${id}`);
});
test('household measures', () => {
  expect(kcal(row('oil', '1'))).toBeCloseTo(120.2, 1); expect(kcal(row('egg', '2'))).toBeCloseTo(143); expect(kcal(row('milk', '237', 'ml'))).toBeCloseTo(kcal(row('milk', '244', 'g')));
  expect(amountLabel(2, 'piece', raw('oil').serving)).toBe('2 tbsp'); expect(amountLabel(2, 'piece', raw('egg').serving)).toBe('2 eggs');
});
test('says which ingredient needs attention', () => {
  const problem = (rows: Row[]) => rowsProblem(rows, rows.map(calcRow));
  expect(problem([])).toBe('Add at least one ingredient.'); expect(problem([row('egg', '1')])).toBeUndefined();
  expect(problem([row('egg', '1'), row('oil', '')])).toMatch(/^Oil, cooking/); expect(problem([row('oil', '1', 'ml')])).toMatch(/^Oil, cooking: .*volume/);
});
test('the dish is split into servings, and saving it as a recipe keeps the entry and recipe together', async () => {
  const rows = [row('egg', '2'), row('oil', '1')], calcs = rows.map(calcRow), dish = { method: 'ingredients' as const, servings: 2, manualTotals: {} }, built = recipeNutrition(dish, consumedOf(calcs));
  expect(built.perServing!.calories).toBeCloseTo((143 + 120.224) / 2);
  const c = calculate(built.profiles, {}, 1, 'serving'); if (!c.ok) throw new Error(c.reason);
  const entry: repo.EntryInput = { date: '2026-12-23', meal: 'lunch', source: 'recipe', name: 'Egg fry', quantity: 1, unit: 'serving', measurementType: 'solid', serving: {}, profiles: built.profiles, basisUsed: c.basis, consumed: c.nutrients };
  await repo.addEntry(entry, undefined, { recipe: { name: 'Egg fry', ...dish, preferredUnit: 'serving' }, ingredients: toIngredients(rows, calcs) });
  const [saved] = await repo.entriesFor('2026-12-23'), [recipe] = await repo.listRecipes();
  expect(saved.recipeId).toBe(recipe.id); expect(recipe.ingredients.map((i) => [i.name, i.quantity])).toEqual([['Egg, raw', 2], ['Oil, cooking', 1]]); expect(await getDb().foods.count()).toBe(0);
  await repo.addEntry({ ...entry, source: 'quick' }); expect(await repo.listRecipes()).toHaveLength(1);
  // If either write fails, neither is kept.
  await expect(repo.addEntry({ ...entry, date: '2026-12-24' }, undefined, { recipe: { name: 'Broken', ...dish, preferredUnit: 'serving' }, ingredients: [{ ...toIngredients(rows, calcs)[0], id: undefined as unknown as string }] })).rejects.toThrow();
  expect(await repo.listRecipes()).toHaveLength(1); expect(await repo.entriesFor('2026-12-24')).toHaveLength(0);
});
