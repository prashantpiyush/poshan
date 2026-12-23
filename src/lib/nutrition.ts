/** The one nutrition calculation engine. Every food, scan, recipe and diary calculation goes through here. */
import { BASES, NUTRIENT_KEYS, type Basis, type NutrientKey, type Nutrients, type Profiles, type Recipe, type RecipeIngredient, type Serving, type Unit } from './types';

export type MissingInfo = 'quantity' | 'nutrition' | 'servingWeight' | 'servingVolume' | 'servingSize' | 'pieces';
export type CalcResult =
  | { ok: true; basis: Basis; factor: number; nutrients: Nutrients }
  | { ok: false; missing: MissingInfo; reason: string };

const pos = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

export const servingWeight = (s: Serving) => (pos(s.weightG) ? s.weightG : s.unit === 'g' && pos(s.size) ? s.size : undefined);
export const servingVolume = (s: Serving) => (pos(s.volumeMl) ? s.volumeMl : s.unit === 'ml' && pos(s.size) ? s.size : undefined);
export const piecesPerServing = (s: Serving) => (s.unit === 'piece' && pos(s.size) ? s.size : undefined);

export const hasNutrients = (n?: Nutrients) => !!n && NUTRIENT_KEYS.some((k) => n[k] !== undefined);

/** Strip undefined / non-finite values so that "missing" is always an absent key. */
export function cleanNutrients(n: Nutrients | undefined): Nutrients {
  const out: Nutrients = {};
  for (const k of NUTRIENT_KEYS) { const v = n?.[k]; if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v; }
  return out;
}
export function cleanProfiles(p: Profiles): Profiles {
  const out: Profiles = {};
  for (const b of BASES) if (hasNutrients(p[b])) out[b] = cleanNutrients(p[b]);
  return out;
}
/** Drops floating point dust (0.1 + 0.2) without losing meaningful precision. */
const tidy = (n: number) => Number(n.toPrecision(12));

export function scale(n: Nutrients, factor: number): Nutrients {
  const out: Nutrients = {};
  for (const k of NUTRIENT_KEYS) { const v = n[k]; if (v !== undefined) out[k] = tidy(v * factor); }
  return out;
}

/** The size of an amount measured in each basis. A basis is absent when no valid conversion exists. */
function factors(quantity: number, unit: Unit, s: Serving): Partial<Record<Basis, number>> {
  const w = servingWeight(s), v = servingVolume(s), p = piecesPerServing(s);
  const servings = unit === 'serving' ? quantity
    : unit === 'piece' ? (p ? quantity / p : undefined)
    : unit === 'g' ? (w ? quantity / w : undefined)
    : v ? quantity / v : undefined;
  const grams = unit === 'g' ? quantity : servings !== undefined && w ? servings * w : undefined;
  const ml = unit === 'ml' ? quantity : servings !== undefined && v ? servings * v : undefined;
  return {
    ...(servings !== undefined && { perServing: servings }),
    ...(grams !== undefined && { per100g: grams / 100 }),
    ...(ml !== undefined && { per100ml: ml / 100 }),
  };
}

const ORDER: Record<Unit, Basis[]> = {
  g: ['per100g', 'perServing', 'per100ml'],
  ml: ['per100ml', 'perServing', 'per100g'],
  serving: ['perServing', 'per100g', 'per100ml'],
  piece: ['perServing', 'per100g', 'per100ml'],
};

function explain(profiles: Profiles, s: Serving, unit: Unit): { missing: MissingInfo; reason: string } {
  const piece = s.pieceName || 'piece';
  if (unit === 'piece' && !piecesPerServing(s))
    return { missing: 'pieces', reason: `To log by ${piece}, set the serving size in pieces (for example "1 serving = 1 ${piece}").` };
  const has = (b: Basis) => hasNutrients(profiles[b]);
  if (unit === 'g')
    return has('perServing')
      ? { missing: 'servingWeight', reason: 'Nutrition is known per serving only. Enter the serving weight in grams, or add per-100 g values.' }
      : { missing: 'servingWeight', reason: 'Nutrition is known per 100 ml only, and 1 ml is not assumed to weigh 1 g. Enter both the weight and the volume of a serving, or add per-100 g values.' };
  if (unit === 'ml')
    return has('perServing')
      ? { missing: 'servingVolume', reason: 'Nutrition is known per serving only. Enter the serving volume in ml, or add per-100 ml values.' }
      : { missing: 'servingVolume', reason: 'Nutrition is known per 100 g only, and 1 ml is not assumed to weigh 1 g. Enter both the weight and the volume of a serving, or add per-100 ml values.' };
  return has('per100g')
    ? { missing: 'servingWeight', reason: 'Nutrition is known per 100 g only. Enter the serving weight in grams, or add per-serving values.' }
    : { missing: 'servingVolume', reason: 'Nutrition is known per 100 ml only. Enter the serving volume in ml, or add per-serving values.' };
}

export function calculate(profiles: Profiles, serving: Serving, quantity: number, unit: Unit): CalcResult {
  if (!pos(quantity)) return { ok: false, missing: 'quantity', reason: 'Enter a quantity greater than zero.' };
  if (!BASES.some((b) => hasNutrients(profiles[b]))) return { ok: false, missing: 'nutrition', reason: 'No nutrition values have been entered yet.' };
  const f = factors(quantity, unit, serving);
  const usable = ORDER[unit].filter((b) => hasNutrients(profiles[b]) && f[b] !== undefined);
  if (!usable.length) return { ok: false, ...explain(profiles, serving, unit) };
  // The first usable basis wins. A nutrient it lacks is taken from another profile only when that one is convertible too.
  const nutrients: Nutrients = {};
  for (const b of [...usable].reverse()) Object.assign(nutrients, scale(cleanNutrients(profiles[b]), f[b]!));
  return { ok: true, basis: usable[0], factor: f[usable[0]]!, nutrients };
}

/** How many times larger amount B is than amount A, or undefined if they cannot be compared. */
export function amountRatio(s: Serving, a: { quantity: number; unit: Unit }, b: { quantity: number; unit: Unit }): number | undefined {
  if (!pos(a.quantity) || !pos(b.quantity)) return undefined;
  if (a.unit === b.unit) return b.quantity / a.quantity;
  const fa = factors(a.quantity, a.unit, s), fb = factors(b.quantity, b.unit, s);
  for (const k of BASES) if (fa[k] && fb[k]) return fb[k]! / fa[k]!;
  return undefined;
}

export interface Sum { totals: Nutrients; /** nutrients for which at least one item had no (complete) data */ incomplete: NutrientKey[] }
export function sumNutrients(items: { consumed: Nutrients; incomplete?: NutrientKey[] }[]): Sum {
  const totals: Nutrients = {}, incomplete: NutrientKey[] = [];
  for (const k of NUTRIENT_KEYS) {
    let gap = false;
    for (const it of items) {
      const v = it.consumed[k];
      if (v === undefined) gap = true;
      else { totals[k] = tidy((totals[k] ?? 0) + v); if (it.incomplete?.includes(k)) gap = true; }
    }
    if (gap) incomplete.push(k);
  }
  return { totals, incomplete };
}

export interface RecipeNutrition { totals: Nutrients; incomplete: NutrientKey[]; per100g?: Nutrients; perServing?: Nutrients; profiles: Profiles; serving: Serving }
type RecipeShape = Pick<Recipe, 'method' | 'finishedWeightG' | 'servings' | 'servingSizeG' | 'manualTotals'>;

export function recipeNutrition(r: RecipeShape, ingredients: Pick<RecipeIngredient, 'consumed'>[]): RecipeNutrition {
  const { totals, incomplete } = r.method === 'ingredients' ? sumNutrients(ingredients) : { totals: cleanNutrients(r.manualTotals), incomplete: [] };
  const w = pos(r.finishedWeightG) ? r.finishedWeightG : undefined;
  const count = pos(r.servings) ? r.servings : undefined;
  const servingG = pos(r.servingSizeG) ? r.servingSizeG : w && count ? w / count : undefined;
  const any = hasNutrients(totals);
  const per100g = any && w ? scale(totals, 100 / w) : undefined;
  // An explicit serving weight decides the serving; otherwise the pot is split equally.
  const perServing = !any ? undefined : w && servingG ? scale(totals, servingG / w) : count ? scale(totals, 1 / count) : undefined;
  return {
    totals, incomplete: incomplete.filter((k) => totals[k] !== undefined), per100g, perServing,
    profiles: { ...(per100g && { per100g }), ...(perServing && { perServing }) },
    serving: servingG ? { size: servingG, unit: 'g', weightG: servingG } : {},
  };
}
