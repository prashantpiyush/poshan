import { describe, expect, it } from 'vitest';
import { amountRatio, calculate, recipeNutrition, sumNutrients } from '../src/lib/nutrition';
import { addDays, isISODate, oldestDaysRange, weekStart } from '../src/lib/date';
import { normalizeBarcode, upcEtoA } from '../src/lib/barcode';
import { parseNum, servingLabel } from '../src/lib/format';

const kcal = (r: ReturnType<typeof calculate>) => (r.ok ? r.nutrients.calories : r.missing);
describe('calculate', () => {
  it('grams, ml and fractional servings', () => {
    expect(kcal(calculate({ per100g: { calories: 480 } }, {}, 10, 'g'))).toBe(48);
    expect(kcal(calculate({ per100ml: { calories: 60 } }, {}, 150, 'ml'))).toBe(90);
    expect(kcal(calculate({ perServing: { calories: 96 } }, {}, 1.5, 'serving'))).toBe(144);
  });
  it('uses the matching profile even when both exist and disagree', () => {
    const p = { per100g: { calories: 480 }, perServing: { calories: 100 } }, s = { size: 20, unit: 'g' as const };
    expect(calculate(p, s, 1, 'serving')).toMatchObject({ basis: 'perServing', nutrients: { calories: 100 } });
    expect(calculate(p, s, 20, 'g')).toMatchObject({ basis: 'per100g', nutrients: { calories: 96 } });
  });
  it('converts only through known serving sizes', () => {
    expect(kcal(calculate({ per100g: { calories: 480 } }, { size: 20, unit: 'g' }, 1.5, 'serving'))).toBe(144);
    expect(kcal(calculate({ perServing: { calories: 96 } }, { weightG: 20 }, 10, 'g'))).toBe(48);
    expect(kcal(calculate({ per100g: { calories: 100 } }, {}, 1, 'serving'))).toBe('servingWeight');
    expect(kcal(calculate({ per100g: { calories: 100 } }, {}, 100, 'ml'))).toBe('servingVolume');
    expect(kcal(calculate({ per100g: { calories: 100 } }, { size: 200, unit: 'ml' }, 100, 'ml'))).toBe('servingVolume');
    expect(kcal(calculate({ per100g: { calories: 100 } }, { size: 200, unit: 'ml', weightG: 206 }, 200, 'ml'))).toBe(206);
  });
  it('pieces', () => {
    const s = { size: 4, unit: 'piece' as const, pieceName: 'biscuit', weightG: 30 };
    expect(kcal(calculate({ perServing: { calories: 140 } }, s, 2, 'piece'))).toBe(70);
    expect(kcal(calculate({ per100g: { calories: 400 } }, s, 1, 'piece'))).toBe(30);
    expect(kcal(calculate({ perServing: { calories: 140 } }, {}, 2, 'piece'))).toBe('pieces');
  });
  it('keeps missing nutrients missing and zero as zero', () => {
    const r = calculate({ per100g: { calories: 50, fat: 0 } }, {}, 200, 'g');
    expect(r.ok && r.nutrients).toEqual({ calories: 100, fat: 0 });
    expect(kcal(calculate({ per100g: {} }, {}, 10, 'g'))).toBe('nutrition');
    expect(kcal(calculate({ per100g: { calories: 1 } }, {}, 0, 'g'))).toBe('quantity');
  });
  it('sums and flags gaps', () => {
    const r = sumNutrients([{ consumed: { calories: 0.1, fat: 1 } }, { consumed: { calories: 0.2 } }]);
    expect(r.totals).toEqual({ calories: 0.3, fat: 1 });
    expect(r.incomplete).toContain('fat'); expect(r.incomplete).not.toContain('calories'); expect(r.totals.sodium).toBeUndefined();
  });
  it('compares amounts', () => {
    expect(amountRatio({ weightG: 50 }, { quantity: 1, unit: 'serving' }, { quantity: 100, unit: 'g' })).toBe(2);
    expect(amountRatio({}, { quantity: 1, unit: 'serving' }, { quantity: 100, unit: 'g' })).toBeUndefined();
  });
});
describe('recipes', () => {
  const manual = { method: 'manual' as const, finishedWeightG: 800, servingSizeG: 200, manualTotals: { calories: 1200 } };
  it('pulao example', () => {
    const r = recipeNutrition(manual, []);
    expect(r.per100g?.calories).toBe(150); expect(r.perServing?.calories).toBe(300);
    expect(kcal(calculate(r.profiles, r.serving, 1.5, 'serving'))).toBe(450);
    expect(kcal(calculate(r.profiles, r.serving, 100, 'g'))).toBe(150);
  });
  it('ingredients use cooked weight, and gaps are reported', () => {
    const r = recipeNutrition({ ...manual, method: 'ingredients', servingSizeG: undefined, servings: 4 }, [{ consumed: { calories: 700, protein: 10 } }, { consumed: { calories: 100 } }]);
    expect(r.per100g?.calories).toBe(100); expect(r.perServing?.calories).toBe(200); expect(r.incomplete).toEqual(['protein']);
  });
  it('without a weight only servings work', () => {
    const r = recipeNutrition({ method: 'manual', servings: 4, manualTotals: { calories: 800 } }, []);
    expect(r.per100g).toBeUndefined(); expect(r.perServing?.calories).toBe(200);
  });
});
describe('dates', () => {
  it('basics', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01'); expect(weekStart('2026-12-27')).toBe('2026-12-21');
    expect(isISODate('2026-02-30')).toBe(false);
  });
  it('oldest 30 days from 24 Nov 2026 is 24 Nov – 23 Dec', () => {
    expect(oldestDaysRange('2026-11-24', '2027-03-01', 30)).toEqual({ start: '2026-11-24', end: '2026-12-23' });
  });
});
describe('barcodes', () => {
  it('validates and normalises', () => {
    expect(normalizeBarcode('2000000001012')).toEqual({ ok: true, code: '2000000001012' });
    expect(normalizeBarcode('2000000001013').ok).toBe(false);
    expect(normalizeBarcode('200000001018')).toEqual({ ok: true, code: '0200000001018' });
    expect(normalizeBarcode('96385074')).toEqual({ ok: true, code: '96385074' });
    expect(upcEtoA('04252614')).toBe('042100005264');
    expect(normalizeBarcode('04252614', 'UPCE')).toEqual({ ok: true, code: '0042100005264' });
  });
});
it('parses typed numbers', () => {
  expect(parseNum('1,5')).toBe(1.5); expect(parseNum('1/2')).toBe(0.5); expect(parseNum('1 1/2')).toBe(1.5); expect(parseNum('1,200')).toBe(1200);
  expect(parseNum('')).toBeUndefined(); expect(parseNum('abc')).toBeNaN(); expect(parseNum('-3')).toBeNaN();
  expect(servingLabel({ size: 1, unit: 'piece', pieceName: 'slice', weightG: 25 })).toBe('1 slice · 25 g');
});
