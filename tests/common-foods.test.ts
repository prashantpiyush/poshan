import { expect, test } from 'vitest';
import { COMMON_FOODS, commonBeside } from '../src/lib/commonFoods';
import { calculate } from '../src/lib/nutrition';
import { amountLabel } from '../src/lib/format';

const get = (id: string) => COMMON_FOODS.find((f) => f.id === `common:${id}`)!;
test('every built-in food has a unique ID, plausible values and can be logged in its usual unit', () => {
  expect(new Set(COMMON_FOODS.map((f) => f.id)).size).toBe(COMMON_FOODS.length);
  for (const f of COMMON_FOODS) expect(calculate(f.nutrition, f.serving, 1, f.preferredUnit).ok, f.name).toBe(true);
  for (const f of COMMON_FOODS.filter((x) => x.nutritionSource === 'usda')) {
    const n = f.nutrition.per100g!;
    for (const k of ['calories', 'protein', 'carbs', 'fat'] as const) expect(n[k], `${f.name} ${k}`).toBeTypeOf('number');
    expect(n.protein! + n.carbs! + n.fat!, f.name).toBeLessThanOrEqual(101);
  }
});
test('pieces use the USDA weight, and unknown values stay missing', () => {
  const b = get('banana'), r = calculate(b.nutrition, b.serving, 2, 'piece');
  expect(r.ok && r.nutrients.calories).toBeCloseTo(210.04);
  expect(get('chikoo').nutrition.per100g).not.toHaveProperty('sugar');
});
test('an edited food hides the built-in one', () => { expect(commonBeside([{ id: 'common:banana' }]).some((f) => f.id === 'common:banana')).toBe(false); });
test('plurals of piece names', () => { expect(['cherry', 'peach', 'date'].map((pieceName) => amountLabel(2, 'piece', { pieceName }))).toEqual(['2 cherries', '2 peaches', '2 dates']); });
