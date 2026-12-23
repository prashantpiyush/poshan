import { describe, expect, it } from 'vitest';
import { mapProduct } from '../src/lib/off';
import { parseLabel, valuesOf } from '../src/lib/ocrParse';
import noodles from './fixtures/off-2000000001012.json';
import cola from './fixtures/off-2000000001029.json';
import chips from './fixtures/off-2000000001036.json';

describe('Open Food Facts (shape of real responses, fictional products)', () => {
  it('Noodles: prepared-only values, sodium g→mg, both profiles', () => {
    const { draft, warnings } = mapProduct(noodles, '2000000001012');
    expect(draft.nutrition.per100g).toMatchObject({ calories: 384, protein: 8.2, addedSugar: 1.3, sodium: 1028.3 });
    expect(draft.nutrition.perServing).toMatchObject({ calories: 269, sodium: 720 });
    expect(draft.serving).toMatchObject({ size: 70, unit: 'g', weightG: 70 });
    expect(draft.allergens).toBe('Gluten'); expect(draft.sourceData?.prepared).toBe(true); expect(warnings.join()).toContain('prepared');
  });
  it('Cola: "_100g" means per 100 ml', () => {
    const { draft } = mapProduct(cola, '2000000001029');
    expect(draft.nutrition.per100g).toBeUndefined();
    expect(draft.nutrition.per100ml).toMatchObject({ calories: 44, sugar: 10.9, fat: 0 });
    expect(draft).toMatchObject({ measurementType: 'liquid', preferredUnit: 'ml', serving: { volumeMl: 330 } });
  });
  it("Chips: no serving is invented", () => {
    const { draft } = mapProduct(chips, '2000000001036');
    expect(draft.nutrition.perServing).toBeUndefined(); expect(draft.serving).toEqual({});
    expect(draft.nutrition.per100g).toMatchObject({ calories: 554, sodium: 204, transFat: 0.1 }); expect(draft.ingredients).not.toContain('&quot;');
  });
  it('survives an empty product and rejects foreign images', () => {
    expect(mapProduct({ image_url: 'https://evil.test/a.jpg' }, '1').draft).toMatchObject({ name: '', nutrition: {}, imageUrl: undefined });
  });
});

describe('label parser', () => {
  it('two columns with RDA', () => {
    const r = parseLabel(['NUTRITIONAL INFORMATION (Approx.)', 'Serving size: 30 g', 'Nutrients Per 100 g Per Serve %RDA* per serve', 'Energy (kcal) 480 144 7%', 'Protein (g) 7.0 2.1 4%', 'Carbohydrate (g) 65.5 19.7',
      'of which Total Sugars (g) 22.0 6.6', 'Added Sugars (g) 20.0 6.0 12%', 'Total Fat (g) 21.0 6.3 9%', 'Saturated Fat (g) 10.0 3.0 14%', 'Trans Fat (g) 0.1 0.03 2%', 'Cholesterol (mg) 0 0', 'Dietary Fibre (g) 2.5 0.8', 'Sodium (mg) 1,250 375 19%']);
    expect(valuesOf(r.columns.per100g)).toEqual({ calories: 480, protein: 7, carbs: 65.5, sugar: 22, addedSugar: 20, fat: 21, saturatedFat: 10, transFat: 0.1, fibre: 2.5, sodium: 1250 });
    expect(valuesOf(r.columns.perServing)).toMatchObject({ calories: 144, transFat: 0.03, sodium: 375 });
    expect(r.serving).toMatchObject({ size: 30, unit: 'g' });
  });
  it('serving column first', () => {
    const r = parseLabel(['Per serving (25 g) Per 100 g', 'Energy 120 kcal 480 kcal', 'Protein 2 g 8 g']);
    expect(valuesOf(r.columns.perServing)).toEqual({ calories: 120, protein: 2 }); expect(valuesOf(r.columns.per100g)).toEqual({ calories: 480, protein: 8 });
    expect(r.serving.size).toBe(25);
  });
  it('per 100 ml, kJ and kcal, salt, comma decimals', () => {
    const r = parseLabel(['Per 100 ml', 'Energy 185 kJ / 44 kcal', 'Carbohydrate 10,9 g', 'Salt 0.5 g']);
    expect(valuesOf(r.columns.per100ml)).toEqual({ calories: 44, carbs: 10.9, sodium: 200 }); expect(r.columns.per100ml?.sodium?.uncertain).toBe(true);
    expect(valuesOf(parseLabel(['Per 100 g', 'Energy (kJ/kcal) 2008/480']).columns.per100g)).toEqual({ calories: 480 });
    expect(valuesOf(parseLabel(['Per 100 g', 'Energy (kJ) 2008']).columns.per100g)).toEqual({ calories: 479.9 });
  });
  it('flags a lost decimal point by comparing the columns', () => {
    const r = parseLabel(['Serving size 30 g', 'Per 100 g Per Serve', 'Protein (g) 72 2.2', 'Total Fat (g) 21.0 6.3']);
    expect(r.columns.per100g?.protein?.reason).toContain('decimal'); expect(r.columns.per100g?.fat?.uncertain).toBe(false);
  });
  it('does not guess a basis', () => {
    const r = parseLabel(['Nutrition Facts', 'Energy 100 kcal', 'Protein 3 g']);
    expect(r.columns).toEqual({}); expect(valuesOf(r.unassigned)).toEqual({ calories: 100, protein: 3 });
  });
  it('repairs digits and flags doubtful values', () => {
    const r = parseLabel(['Per 100 g', 'Energy 48O kcal', 'Protein 7.O g', 'Total Fat 5 g', 'Saturated Fat 50 g', { words: [{ text: 'Sodium' }, { text: '(mg)' }, { text: '300', confidence: 40 }] }]);
    expect(valuesOf(r.columns.per100g)).toMatchObject({ calories: 480, protein: 7, sodium: 300 });
    expect(r.columns.per100g?.saturatedFat?.uncertain).toBe(true); expect(r.columns.per100g?.sodium?.uncertain).toBe(true);
  });
});
