import { NUTRIENTS, type NutrientKey, type Serving, type Unit } from './types';

/** Rounding happens here and only here. */
export function fmt(n: number | undefined, key: NutrientKey = 'protein'): string {
  if (n === undefined) return '–';
  const whole = key === 'calories' || key === 'sodium';
  return n.toLocaleString('en-IN', { maximumFractionDigits: whole ? 0 : 1 });
}
export const fmtU = (n: number | undefined, key: NutrientKey) => (n === undefined ? '–' : `${fmt(n, key)} ${NUTRIENTS[key].unit}`);
/** For estimates, which are not exact to the last kcal: to the nearest 10, or 5 for small amounts. */
export const fmtAbout = (kcal: number | undefined) => { if (kcal === undefined) return '–'; const step = kcal >= 100 ? 10 : kcal >= 10 ? 5 : 1; return `about ${fmt(Math.round(kcal / step) * step, 'calories')} kcal`; };
export const fmtQty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

const plural = (w: string, n: number) => (n === 1 || /s$|^tb?sp$/i.test(w) ? w : /[^aeiou]y$/i.test(w) ? `${w.slice(0, -1)}ies` : /(ch|sh|x)$/i.test(w) ? `${w}es` : `${w}s`);
export function unitLabel(u: Unit, s: Serving, n = 2) {
  if (u === 'serving') return plural('serving', n);
  if (u === 'piece') return plural(s.pieceName || 'piece', n);
  return u;
}
export const amountLabel = (q: number, u: Unit, s: Serving) => `${fmtQty(q)} ${unitLabel(u, s, q)}`;
export function servingLabel(s: Serving): string | undefined {
  const bits: string[] = [];
  if (s.description) bits.push(s.description);
  if (s.size && s.unit) bits.push(amountLabel(s.size, s.unit, s));
  if (s.weightG && s.unit !== 'g') bits.push(`${fmtQty(s.weightG)} g`);
  if (s.volumeMl && s.unit !== 'ml') bits.push(`${fmtQty(s.volumeMl)} ml`);
  return bits.length ? [...new Set(bits)].join(' · ') : undefined;
}
/** Accepts "1.5", "1,5" and "1/2". Empty means missing, NaN means invalid. */
export function parseNum(raw: string): number | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  const frac = s.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
  if (frac) return Number(frac[3]) ? Number(frac[1] ?? 0) + Number(frac[2]) / Number(frac[3]) : NaN;
  const norm = /^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(norm) ? Number(norm) : NaN;
}
export const numStr = (n: number | undefined) => (n === undefined ? '' : String(Number(n.toFixed(4))));
