import { describe, expect, it } from 'vitest';
import { toRows, vote } from '../src/lib/labelReader';
import { nutrientOf, parseLabel } from '../src/lib/ocrParse';

const r = (text: string, confidence = 95) => ({ text, confidence });
describe('reading labels from photos', () => {
  it('recognises misspelt labels without confusing similar nutrients', () => {
    expect(['arbohvarate (g)', 'talSugarsig', 'dded Sogars (q)', 'Trams Fat (g)', 'Total Fat(g)', 'Protein igl', 'of which sugars', 'Cholesterot(mg)', 'Alfowance per serving'].map(nutrientOf))
      .toEqual(['carbs', 'sugar', 'addedSugar', 'transFat', 'fat', 'protein', 'sugar', undefined, undefined]);
  });
  it('keeps a decimal point seen once, but marks the value as doubtful', () => {
    expect(vote([r('64'), r('64'), r('64'), r('6.4', 80)])).toEqual({ text: '6.4', confidence: 60 });
    expect(vote([r('521'), r('521'), r('527', 50)])).toEqual({ text: '521', confidence: 95 });
    expect(vote([r('abc')])).toBeUndefined();
  });
  it('fills in an impossible missing decimal point and flags it', () => {
    const l = parseLabel(['Serwing size 109', 'Amount per 100q', 'Energy (kcal) 521', 'Carbobydrate (g) 514', 'Sodium (mg) 380']);
    expect(l.serving).toMatchObject({ size: 10, unit: 'g' });
    expect(l.columns.per100g!.carbs).toMatchObject({ value: 51.4, uncertain: true });
    expect(l.columns.per100g!.sodium!.value).toBe(380);
  });
  it('orders columns by position when their headings land on different lines', () => {
    const w = (text: string, x: number) => ({ text, x, confidence: 95 });
    const l = parseLabel([{ words: [w('Per Serve', 600)] }, { words: [w('Nutrients', 100), w('Per 100 g', 400)] }, { words: [w('Energy (kcal)', 100), w('480', 400), w('144', 600)] }]);
    expect([l.columns.per100g!.calories!.value, l.columns.perServing!.calories!.value]).toEqual([480, 144]);
  });
  it('joins tilted rows by their own slope', () => {
    const w = (x: number, y: number, width: number) => ({ x, y, w: width, h: 30, slope: -0.05 });
    expect(toRows([w(100, 100, 180), w(500, 80, 60), w(100, 140, 180), w(500, 120, 60)]).map((x) => x.map((v) => v.y))).toEqual([[100, 80], [140, 120]]);
  });
});
