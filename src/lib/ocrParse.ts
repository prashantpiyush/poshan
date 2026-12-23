/** Turns OCR text lines from an Indian nutrition panel into editable values. Pure, so it can be tested without images. */
import { NUTRIENT_KEYS, type Basis, type NutrientKey, type Nutrients, type Serving } from './types';

export interface OcrWord { text: string; confidence?: number; /** Horizontal position in the photo. */ x?: number }
export interface OcrLine { words: OcrWord[] }
export interface ParsedValue { value: number; confidence?: number; uncertain: boolean; reason?: string }
export interface ParsedLabel {
  columns: Partial<Record<Basis, Partial<Record<NutrientKey, ParsedValue>>>>;
  /** Values with no recognisable basis; the user has to say what they are per. */
  unassigned?: Partial<Record<NutrientKey, ParsedValue>>;
  serving: Serving;
}
export const LOW_CONFIDENCE = 75;

const ROWS: [NutrientKey | 'salt', RegExp][] = [
  // Order matters: specific labels before the general ones they contain.
  ['addedSugar', /added\s*sugar/i],
  ['sugar', /sugars?\b/i],
  ['saturatedFat', /saturate[ds]?/i],
  ['transFat', /\btrans\b/i],
  ['calories', /energy|calorie|\bkcal\b/i],
  ['protein', /prote[il1]n/i],
  ['carbs', /carboh?[yv]?drate|\bcarbs?\b/i],
  ['fibre', /fib(re|er)/i],
  ['fat', /\bfats?\b/i],
  ['sodium', /sod[il1]um/i],
  ['salt', /\bsalt\b/i],
];
const IGNORE = /mono\s*-?\s*unsaturated|poly\s*-?\s*unsaturated|unsaturated|cholesterol|ingredients?\s*:|contains\b/i;
/** Edit distance, for labels with a few misread letters. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
const NAMES: [NutrientKey | 'other', string[]][] = [
  ['calories', ['energy', 'calories']], ['protein', ['protein', 'proteins']], ['carbs', ['carbohydrate', 'carbohydrates', 'totalcarbohydrate']], ['sugar', ['totalsugars', 'totalsugar', 'sugars']], ['addedSugar', ['addedsugars', 'addedsugar']],
  ['fat', ['totalfat']], ['saturatedFat', ['saturatedfat', 'saturates']], ['transFat', ['transfat', 'transfattyacids']], ['fibre', ['dietaryfibre', 'dietaryfiber']], ['sodium', ['sodium']], ['other', ['cholesterol', 'monounsaturatedfat', 'polyunsaturatedfat', 'potassium', 'calcium']],
];
/** The nutrient a row is about: an exact label first, then the closest name if only a few letters differ. */
export function nutrientOf(text: string): NutrientKey | 'salt' | undefined {
  if (IGNORE.test(text)) return undefined;
  const exact = ROWS.find(([, re]) => re.test(text));
  if (exact && exact[0] !== 'fat' && exact[0] !== 'sugar') return exact[0];
  const label = text.split(/\s\S*\d/)[0].replace(/\s*[([{il1]?\s*[me]?[gq][)\]}il1]?\W*$/i, '').toLowerCase().replace(/[^a-z]/g, '');
  if (label.length < 5 || label.length > 20) return exact?.[0];
  let best: NutrientKey | 'other' | undefined, score = 0.34;
  for (const [k, names] of NAMES) for (const n of names) { const d = distance(label, n) / n.length; if (d < score) { score = d; best = k; } }
  return exact && !best ? exact[0] : best === 'other' ? undefined : best; // "Trams Fat" and "dded Sugars" contain a general name but mean a specific one
}
const NUM = /(<|less than\s*)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)\s*(kcals?|cals?|kj|mg|mcg|µg|g|ml|%)?/gi;

const toNumber = (s: string) => Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.'));
/** Repairs O/o, l/I/| inside tokens that are clearly meant to be numbers. */
const fixDigits = (t: string) => (/\d/.test(t) || /^[OoQ][.,]?[OoQ]*(g|mg)?$/.test(t)) && /^[<(]?[\dOoQlI|.,]+(g|mg|kcal|kj|ml|%)?[),;]?$/i.test(t)
  ? t.replace(/[OoQ](?=[\dOoQlI|.,]|g|mg|k|%|[),;]|$)/g, '0').replace(/[lI|](?=[\d.,OolI|]|g|k|%|[),;]|$)/g, '1') : t;

const BASIS_RE: [Basis, RegExp][] = [
  ['per100ml', /(?:per\s*)?100\s*m\s*[l1I]\b/gi],
  ['per100g', /(?:per\s*)?100\s*g(?:m|ms|rams?)?\b/gi],
  ['perServing', /(?:per|\/|each)\s*(?:\d+(?:\.\d+)?\s*(?:g|ml)\s*)?(?:serv(?:e|ing)|portion|sachet|pack|piece|biscuit)s?\b|\bper\s+(?!100\b)\d+(?:\.\d+)?\s*(?:g|ml)\b/gi],
];
function basesIn(text: string): Basis[] {
  const hits: [number, Basis][] = [];
  for (const [b, re] of BASIS_RE) { re.lastIndex = 0; const m = re.exec(text); if (m) hits.push([m.index, b]); }
  return hits.sort((a, b) => a[0] - b[0]).map((h) => h[1]);
}

function parseServing(text: string): Serving {
  const tries = [
    /serv(?:e|ing)\s*(?:size|quantity)?\s*[:\-–=]?\s*(?:approx\.?\s*)?\(?\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\b/i,
    /per\s*(?:serv(?:e|ing)|portion)\s*\(?\s*(?:approx\.?\s*)?(\d+(?:[.,]\d+)?)\s*(g|ml)\b/i,
    /per\s*(?!100(?:\D|$))(\d+(?:[.,]\d+)?)\s*(g|ml)\s*(?:serv|portion)?/i,
    /serv(?:e|ing)\s*size[^\n]{0,30}?\(\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\s*\)/i,
  ];
  for (const re of tries) {
    const m = text.match(re);
    if (m) {
      const size = toNumber(m[1]), unit = m[2].toLowerCase() as 'g' | 'ml';
      if (size > 0) return unit === 'g' ? { size, unit, weightG: size } : { size, unit, volumeMl: size };
    }
  }
  return {};
}

interface Cell { n: number; unit?: string; less: boolean; confidence?: number }
function cells(words: OcrWord[]): Cell[] {
  let text = '';
  const spans: { start: number; end: number; confidence?: number }[] = [];
  for (const w of words) { const s = text.length; text += w.text + ' '; spans.push({ start: s, end: text.length - 1, confidence: w.confidence }); }
  return [...text.matchAll(NUM)].map((m) => {
    const at = m.index + m[0].indexOf(m[2]);
    return { n: toNumber(m[2]), unit: m[3]?.toLowerCase(), less: !!m[1], confidence: spans.find((s) => at >= s.start && at < s.end)?.confidence };
  });
}

export function parseLabel(input: (string | OcrLine)[]): ParsedLabel {
  const lines = input.map((l) => (typeof l === 'string' ? { words: l.split(/\s+/).filter(Boolean).map((text): OcrWord => ({ text })) } : l))
    .map((l) => ({ words: l.words.map((w) => ({ ...w, text: fixDigits(w.text.replace(/(\d\s*)q\b/g, '$1g')) })) }));
  const texts = lines.map((l) => l.words.map((w) => w.text).join(' '));
  const all = texts.join('\n');
  // A serving size always has a unit, so "109" there is a misread "10 g".
  const serving = parseServing(all.replace(/\bser(?:w|vv|y)ing/gi, 'serving').replace(/(serving\s*size\D{0,12}\d+(?:\.\d+)?)\s*[9q](?=\s*(?:\n|$))/gi, '$1 g'));

  // Header: column order as printed, usually on one line but sometimes split across the lines above the table.
  const firstRow = texts.findIndex((t) => nutrientOf(t) && /\d/.test(t.replace(/100\s*(g|ml)/gi, '')));
  const headerLines = texts.slice(0, firstRow < 0 ? texts.length : firstRow + 1);
  let bases: Basis[] = [];
  for (const t of headerLines) for (const b of basesIn(t.replace(/serv(e|ing)\s*size.*$/i, ''))) if (!bases.includes(b)) bases.push(b);
  if (!bases.length) for (const b of basesIn(all)) if (!bases.includes(b)) bases.push(b);
  if (bases.includes('per100g') && bases.includes('per100ml')) bases = bases.filter((b) => b !== (serving.unit === 'ml' ? 'per100g' : 'per100ml'));
  // Column order follows the printed position when it is known, because headings can land on different lines.
  const place = new Map<Basis, number>();
  for (const l of lines.slice(0, headerLines.length)) for (const w of l.words) if (w.x !== undefined && !/size/i.test(w.text)) for (const b of basesIn(w.text)) if (!place.has(b)) place.set(b, w.x);
  if (bases.every((b) => place.has(b))) bases.sort((a, b) => place.get(a)! - place.get(b)!);
  const slots: (Basis | 'none')[] = bases.length ? bases : ['none'];

  const found: Partial<Record<Basis | 'none', Partial<Record<NutrientKey, ParsedValue>>>> = {};
  const put = (slot: Basis | 'none', k: NutrientKey, v: ParsedValue) => { const col = (found[slot] ??= {}); if (!col[k]) col[k] = v; };

  lines.forEach((line, i) => {
    const text = texts[i];
    const key = nutrientOf(text);
    if (!key) return;
    // Drop the label itself, so digits in "100 g" headings or "Vitamin B12" are never read as values.
    const at = Math.max(0, text.search(ROWS.find(([k]) => k === key)![1]));
    let acc = 0;
    const words = line.words.filter((w) => { const s = acc; acc += w.text.length + 1; return s + w.text.length > at; });
    let rowText = words.map((w) => w.text).join(' ');
    if (basesIn(rowText).length && !/\d/.test(rowText.replace(/(per\s*)?100\s*(g|ml)/gi, ''))) return;
    let cs = cells(words).filter((c) => c.unit !== '%');
    if (/100\s*(g|ml)\b/i.test(rowText) && cs[0]?.n === 100) cs = cs.slice(1);

    // Unit printed with the label, e.g. "Sodium (mg)".
    const labelUnit = rowText.match(/[([]\s*(kcal|kj|mg|g)\b|,\s*(kcal|kj|mg|g)\b/i)?.slice(1).find(Boolean)?.toLowerCase();
    if (key === 'calories') {
      const kc = cs.filter((c) => /^k?cal/.test(c.unit ?? '')), kj = cs.filter((c) => c.unit === 'kj');
      const dual = rowText.match(/(kj|kcal)\s*[/|]\s*(kj|kcal)/i);
      if (dual && dual[1].toLowerCase() !== dual[2].toLowerCase() && !kc.length && cs.length >= 2) {
        const first = dual[1].toLowerCase() === 'kcal' ? 0 : 1; // printed as "2008 / 480"
        cs = cs.filter((_, x) => x % 2 === first).map((c) => ({ ...c, unit: 'kcal' }));
      } else if (kc.length) cs = kc;
      else if (kj.length) cs = kj;
      cs = cs.map((c) => ((c.unit ?? labelUnit) === 'kj' ? { ...c, n: Math.round((c.n / 4.184) * 10) / 10 } : c));
    } else cs = cs.filter((c) => !/cal|kj/.test(c.unit ?? ''));

    slots.forEach((slot, j) => {
      const c = cs[j];
      if (!c) return;
      let value = c.n;
      const unit = c.unit ?? labelUnit;
      let reason: string | undefined;
      if (key === 'sodium' || key === 'salt') {
        if (unit === 'g') value *= 1000;
        else if (!unit && key === 'salt') value *= 1000;
        else if (!unit) reason = 'No unit was read; assumed mg';
        if (key === 'salt') { value = Math.round(value / 2.5); reason = 'Calculated from salt'; }
      } else if (key !== 'calories' && unit === 'mg') value /= 1000;
      // More than 100 g in 100 g is impossible, so a faint decimal point was missed: 514 is 51.4.
      if (slot.startsWith('per100') && key !== 'calories' && key !== 'sodium' && key !== 'salt' && value > 100 && value <= 1000 && Number.isInteger(value)) { value /= 10; reason = 'The decimal point could not be read and was filled in'; }
      if (c.less) reason = 'The label says “less than”';
      if (c.confidence !== undefined && c.confidence < LOW_CONFIDENCE) reason ??= 'The text was hard to read';
      put(slot, key === 'salt' ? 'sodium' : key, { value, confidence: c.confidence, uncertain: !!reason, reason });
    });
  });

  for (const [slot, col] of Object.entries(found)) sanityCheck(col!, slot.startsWith('per100'));
  crossCheck(found.per100g, found.perServing, serving.weightG);
  crossCheck(found.per100ml, found.perServing, serving.volumeMl);
  const { none, ...columns } = found;
  return { columns, serving, ...(none && Object.keys(none).length ? { unassigned: none } : {}) };
}

/** Flags values that cannot be right together. It never changes them. */
function sanityCheck(col: Partial<Record<NutrientKey, ParsedValue>>, per100: boolean) {
  const flag = (k: NutrientKey, reason: string) => { const v = col[k]; if (v) { v.uncertain = true; v.reason ??= reason; } };
  const v = (k: NutrientKey) => col[k]?.value;
  for (const k of ['protein', 'carbs', 'sugar', 'addedSugar', 'fat', 'saturatedFat', 'transFat', 'fibre'] as const) if (per100 && (v(k) ?? 0) > 100) flag(k, 'More than 100 g per 100');
  if (per100 && (v('calories') ?? 0) > 905) flag('calories', 'Higher than possible per 100');
  const within = (part: NutrientKey, whole: NutrientKey, why: string) => { if (v(part) !== undefined && v(whole) !== undefined && v(part)! > v(whole)! + 0.05) { flag(part, why); flag(whole, why); } };
  within('sugar', 'carbs', 'Sugar is higher than carbohydrates');
  within('addedSugar', 'sugar', 'Added sugar is higher than total sugar');
  within('saturatedFat', 'fat', 'Saturated fat is higher than total fat');
  within('transFat', 'fat', 'Trans fat is higher than total fat');
  const [e, p, c, f] = [v('calories'), v('protein'), v('carbs'), v('fat')];
  if (e !== undefined && p !== undefined && c !== undefined && f !== undefined) {
    const est = p * 4 + c * 4 + f * 9;
    if (Math.abs(est - e) > Math.max(15, e * 0.25)) for (const k of ['calories', 'protein', 'carbs', 'fat'] as const) flag(k, 'Calories do not match protein, carbs and fat');
  }
}

/** The two printed columns must agree through the serving size. This catches decimal points lost by OCR (7.2 read as 72). */
function crossCheck(per100: Partial<Record<NutrientKey, ParsedValue>> | undefined, perServing: typeof per100, size: number | undefined) {
  if (!per100 || !perServing || !size) return;
  for (const k of NUTRIENT_KEYS) {
    const a = per100[k], b = perServing[k];
    if (!a || !b) continue;
    const want = (a.value * size) / 100;
    if (Math.abs(want - b.value) > Math.max(k === 'calories' || k === 'sodium' ? 6 : 0.6, want * 0.2)) for (const v of [a, b]) { v.uncertain = true; v.reason = 'The two columns do not agree; a decimal point may be missing'; }
  }
}

export const valuesOf = (col: Partial<Record<NutrientKey, ParsedValue>> | undefined): Nutrients => {
  const out: Nutrients = {};
  for (const k of NUTRIENT_KEYS) if (col?.[k]) out[k] = col[k]!.value;
  return out;
};
