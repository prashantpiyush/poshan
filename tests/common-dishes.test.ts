import { expect, test } from 'vitest';
import { COMMON_FOODS, isBuiltIn, searchWords, toEdit } from '../src/lib/commonFoods';
import { energyLine, matches } from '../src/components/FoodPicker';
import { fmtAbout } from '../src/lib/format';
import { calculate } from '../src/lib/nutrition';
import { inOrder, nameRank, similar } from '../src/lib/search';

const dishes = COMMON_FOODS.filter((f) => f.nutritionSource === 'estimate'), get = (id: string) => dishes.find((f) => f.id === `common:${id}`)!;
const find = (q: string) => COMMON_FOODS.filter((f) => matches(f, q)).sort((a, b) => nameRank(a.name, q) - nameRank(b.name, q)).map((f) => f.name);
const near = (q: string) => similar(q, COMMON_FOODS.map((f) => ({ item: f.name, text: `${f.name} ${searchWords(f.id)}` })));

test('dish values are plausible and consistent', () => {
  expect(dishes.length).toBeGreaterThanOrEqual(70);
  for (const f of dishes) {
    const n = f.nutrition.perServing!, size = (f.serving.weightG ?? f.serving.volumeMl)!, energy = 4 * n.protein! + 4 * n.carbs! + 9 * n.fat!;
    expect(size, f.name).toBeGreaterThan(0);
    expect(n.protein! + n.carbs! + n.fat!, f.name).toBeLessThanOrEqual(size);
    expect((n.calories! / size) * 100, `${f.name} per 100`).toBeLessThan(550);
    expect(n.calories!, f.name).toBeLessThan(900);
    expect(Math.abs(n.calories! - energy), `${f.name}: ${n.calories} kcal, ${energy} from macros`).toBeLessThanOrEqual(Math.max(12, n.calories! * 0.15));
    if (n.saturatedFat !== undefined) expect(n.saturatedFat, f.name).toBeLessThanOrEqual(n.fat! + 0.01);
  }
});
test('dishes can be logged by portion and by weight or volume', () => {
  const kcal = (id: string, q: number, u: 'piece' | 'serving' | 'g' | 'ml') => { const f = get(id), r = calculate(f.nutrition, f.serving, q, u); return r.ok ? r.nutrients.calories! : NaN; };
  expect(kcal('hakka-noodles-egg', 1, 'piece')).toBeCloseTo(531.56, 1);
  expect(kcal('hakka-noodles-egg', 175, 'g')).toBeCloseTo(531.56 / 2, 1);
  expect(kcal('idli', 1, 'piece')).toBeCloseTo(kcal('idli', 1, 'serving') / 2);
  expect(kcal('chai-cutting', 200, 'ml')).toBeCloseTo(kcal('chai-cutting', 2, 'piece'));
});
test('everyday words find the dish first', () => {
  expect(find('chai')[0]).toBe('Chai, cutting (roadside)');
  expect(find('irani')[0]).toBe('Irani chai');
  for (const [q, name] of [['momo', 'Momos, veg steamed'], ['dumpling', 'Momos, veg steamed'], ['fried rice', 'Veg fried rice'], ['idly', 'Idli'], ['dosa', 'Dosa, plain'], ['golgappa', 'Pani puri'], ['egg hakka', 'Egg hakka noodles']]) expect(find(q), q).toContain(name);
  expect(find('dosa')[0]).toBe('Dosa, plain');
  for (const [q, name] of [['chicken tikka', 'Chicken tikka'], ['paneer tikka', 'Paneer tikka'], ['chicken wings', 'Chicken wings, fried'], ['maggi', 'Instant noodles, masala'], ['maggie', 'Instant noodles, masala'], ['chicken burger', 'Chicken burger, crispy']]) expect(find(q)[0], q).toBe(name);
  expect(near('chicking wings')[0]).toMatch(/^Chicken wings/);
});
test('recent items come first, then the user\'s own foods, then built-in ones', () => {
  const items = [{ id: 'mine', name: 'Amma\'s paratha' }, { id: 'mine2', name: 'Paratha, home' }, { id: 'b1', name: 'Aloo paratha' }, { id: 'b2', name: 'Paratha, plain' }];
  const ids = (q: string, recent: string[]) => inOrder(items, q, recent, (i) => ({ name: i.name, builtIn: i.id.startsWith('b') })).map((i) => i.id);
  expect(ids('paratha', [])).toEqual(['mine2', 'mine', 'b2', 'b1']);
  expect(ids('paratha', ['b1', 'mine'])).toEqual(['b1', 'mine', 'mine2', 'b2']);
  expect(ids('', [])).toEqual(['mine', 'mine2', 'b1', 'b2']); // nothing typed: the order given
});
test('a dish that is not in the list gets similar ones, and nonsense gets none', () => {
  expect(find('schezwan noodles')).toEqual([]);
  expect(near('schezwan noodles')[0]).toMatch(/hakka noodles/);
  expect(near('paneer momos')[0]).toMatch(/Momos/);
  expect(near('schezwan fried rice')[0]).toMatch(/fried rice/);
  expect(near('chowmin')[0]).toMatch(/hakka noodles/);
  expect(near('xyzzy')).toEqual([]); expect(near('special fried')).toEqual([]); expect(near('')).toEqual([]);
});
test('estimates are shown as such, and editing one makes it the user\'s own', () => {
  expect(energyLine(get('hakka-noodles-egg'))).toBe('1 plate · about 530 kcal · Estimate');
  expect(energyLine(get('idli'))).toMatch(/^2 idlis · about \d+ kcal · Estimate$/);
  expect([fmtAbout(61.2), fmtAbout(2), fmtAbout(undefined)]).toEqual(['about 60 kcal', 'about 2 kcal', '–']);
  const f = get('chai'); expect(isBuiltIn(f)).toBe(true); expect(toEdit(f)).toMatchObject({ id: f.id, nutritionSource: 'user', verified: true }); expect(isBuiltIn({ ...f, updatedAt: '2026-12-23' })).toBe(false);
});
