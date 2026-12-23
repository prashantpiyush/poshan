import { cleanProfiles } from './nutrition';
import type { FoodWithNutrition, NutrientKey, Nutrients, Serving } from './types';

export type FoodDraft = Omit<FoodWithNutrition, 'id' | 'createdAt' | 'updatedAt'>;
export type LookupResult =
  | { status: 'found'; draft: FoodDraft; warnings: string[] }
  | { status: 'not-found' }
  | { status: 'error'; message: string };

const FIELDS = ['code', 'product_name', 'product_name_en', 'generic_name', 'brands', 'quantity', 'product_quantity', 'product_quantity_unit', 'serving_size', 'serving_quantity',
  'serving_quantity_unit', 'nutrition_data_per', 'nutriments', 'ingredients_text', 'ingredients_text_en', 'allergens_tags', 'categories', 'categories_tags', 'image_front_url', 'image_url'].join(',');

type Raw = Record<string, unknown>;
const num = (v: unknown) => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined; };
const ENT: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', '#39': "'", apos: "'", nbsp: ' ' };
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.replace(/&(quot|amp|lt|gt|#39|apos|nbsp);/g, (_, e) => ENT[e]).trim() : undefined);
const tags = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : []);
const tidyNum = (n: number) => Number(n.toPrecision(8));

const KEYS: [NutrientKey, string][] = [
  ['protein', 'proteins'], ['carbs', 'carbohydrates'], ['sugar', 'sugars'], ['addedSugar', 'added-sugars'], ['fat', 'fat'],
  ['saturatedFat', 'saturated-fat'], ['transFat', 'trans-fat'], ['fibre', 'fiber'],
];

/** suffix is '_100g' or '_serving'. Open Food Facts reports sodium and salt in grams; we store sodium in mg. */
function readNutrients(n: Raw, state: '' | '_prepared', suffix: string): Nutrients {
  const g = (k: string) => num(n[`${k}${state}${suffix}`]);
  const out: Nutrients = {};
  const kj = g('energy-kj') ?? g('energy');
  const kcal = g('energy-kcal') ?? (kj !== undefined ? tidyNum(kj / 4.184) : undefined);
  if (kcal !== undefined) out.calories = kcal;
  for (const [ours, theirs] of KEYS) { const v = g(theirs); if (v !== undefined) out[ours] = v; }
  const sodium = g('sodium') ?? (g('salt') !== undefined ? g('salt')! / 2.5 : undefined);
  if (sodium !== undefined) out.sodium = tidyNum(sodium * 1000);
  return out;
}

const isMl = (u?: string) => !!u && /^(ml|cl|dl|l)$/i.test(u);
const isG = (u?: string) => !!u && /^(g|kg|mg)$/i.test(u);

export function mapProduct(p: Raw, barcode: string, fetchedAt = new Date().toISOString()): { draft: FoodDraft; warnings: string[] } {
  const warnings: string[] = [];
  const n = (p.nutriments && typeof p.nutriments === 'object' ? p.nutriments : {}) as Raw;
  let per100 = readNutrients(n, '', '_100g'), perServing = readNutrients(n, '', '_serving');
  const count = (x: Nutrients) => Object.keys(x).length;
  let prepared = false;
  if (!count(per100) && !count(perServing)) {
    per100 = readNutrients(n, '_prepared', '_100g');
    perServing = readNutrients(n, '_prepared', '_serving');
    prepared = count(per100) + count(perServing) > 0;
    if (prepared) warnings.push('Open Food Facts lists these values “as prepared”. Compare them with the pack before relying on them.');
  }

  // The API's "_100g" keys mean "per 100 ml" for liquids, so the basis comes from the product's own units.
  const servingText = str(p.serving_size), quantityText = str(p.quantity);
  const sUnit = str(p.serving_quantity_unit), qUnit = str(p.product_quantity_unit) ?? quantityText?.match(/\d\s*(ml|cl|l|g|kg)\b/i)?.[1];
  const drink = tags(p.categories_tags).some((t) => t === 'en:beverages');
  const liquid = isMl(qUnit) || (!isG(qUnit) && (isMl(sUnit) || (!isG(sUnit) && drink)));
  if (liquid && !isMl(qUnit) && !isMl(sUnit)) warnings.push('This looks like a drink, so values were read as per 100 ml. Please check the pack.');

  const serving: Serving = {};
  const sq = num(p.serving_quantity);
  if (sq) {
    if (isMl(sUnit)) Object.assign(serving, { size: sq, unit: 'ml', volumeMl: sq });
    else if (isG(sUnit)) Object.assign(serving, { size: sq, unit: 'g', weightG: sq });
  }
  if (servingText) serving.description = servingText;

  if ((per100.calories ?? 0) > 905 || ['protein', 'carbs', 'fat'].some((k) => (per100[k as NutrientKey] ?? 0) > 100))
    warnings.push('Some values are higher than physically possible. Please correct them from the pack.');
  if (!count(per100) && !count(perServing)) warnings.push('Open Food Facts has no nutrition values for this product. Scan the nutrition label or enter them.');

  const cat = tags(p.categories_tags).filter((t) => t.startsWith('en:')).at(-1)?.slice(3).replace(/-/g, ' ');
  const allergens = tags(p.allergens_tags).map((t) => t.replace(/^\w+:/, '').replace(/-/g, ' '));
  const image = str(p.image_front_url) ?? str(p.image_url);
  const hasServing = count(perServing) > 0 || !!sq;
  const nutriments = Object.fromEntries(Object.entries(n).filter(([k]) => /^(energy|protein|carbo|sugars|added-sugars|fat|saturated|trans|fiber|sodium|salt)/.test(k)));
  return {
    warnings,
    draft: {
      name: str(p.product_name_en) ?? str(p.product_name) ?? str(p.generic_name) ?? '',
      brand: str(p.brands), barcode, category: cat && cat[0].toUpperCase() + cat.slice(1),
      imageUrl: image && /^https:\/\/([\w-]+\.)*openfoodfacts\.org\//.test(image) ? image : undefined,
      measurementType: liquid ? 'liquid' : 'solid',
      preferredUnit: liquid ? 'ml' : hasServing ? 'serving' : 'g',
      serving, productQuantity: quantityText,
      ingredients: str(p.ingredients_text_en) ?? str(p.ingredients_text),
      allergens: allergens.length ? allergens.map((a) => a[0].toUpperCase() + a.slice(1)).join(', ') : undefined,
      nutritionSource: 'openfoodfacts', verified: false,
      nutrition: cleanProfiles({ [liquid ? 'per100ml' : 'per100g']: per100, perServing }),
      sourceData: { provider: 'openfoodfacts', fetchedAt, nutritionDataPer: str(p.nutrition_data_per), servingSizeText: servingText, productQuantityText: quantityText, prepared, nutriments },
    },
  };
}

/** Sends the barcode and nothing else. */
export async function lookupProduct(barcode: string): Promise<LookupResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { status: 'error', message: 'You are offline. Product lookup needs internet, but you can still add this food by hand.' };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v3/product/${barcode}.json?fields=${FIELDS}`, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 404) return { status: 'not-found' };
    if (!res.ok) return { status: 'error', message: res.status === 429 ? 'Open Food Facts is busy. Please try again in a minute.' : `Open Food Facts returned an error (${res.status}).` };
    const body = (await res.json()) as Raw;
    if (!body.product || typeof body.product !== 'object') return { status: 'not-found' };
    return { status: 'found', ...mapProduct(body.product as Raw, barcode) };
  } catch {
    return { status: 'error', message: 'Could not reach Open Food Facts. Check your connection, or add this food by hand.' };
  } finally { clearTimeout(timer); }
}
