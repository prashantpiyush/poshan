import { getDb, write } from './storage';
import { DEFAULT_SETTINGS, isMeal, newId, putFoodRows } from './repo';
import type { DiaryDB } from './db';
import { isISODate, today } from '../lib/date';
import { cleanNutrients, cleanProfiles } from '../lib/nutrition';
import { BASES, MEASUREMENTS, NUTRIENT_KEYS, UNITS, type DiaryEntry, type FoodNutrientRow, type FoodWithNutrition, type Recipe, type RecipeIngredient, type Settings } from '../lib/types';

export const BACKUP_VERSION = 1;
export interface BackupFile {
  app: 'Poshan';
  description: 'Indian Food Diary';
  backupVersion: number;
  scope: 'full' | 'foods';
  exportedAt: string;
  foods: FoodWithNutrition[];
  diaryEntries: DiaryEntry[];
  recipes: Recipe[];
  recipeIngredients: RecipeIngredient[];
  settings: Partial<Settings>;
}
export type Counts = { foods: number; diaryEntries: number; recipes: number; recipeIngredients: number };

async function readAll(db: DiaryDB, scope: BackupFile['scope']): Promise<BackupFile> {
  return db.transaction('r', db.tables, async () => {
    const [foods, rows] = await Promise.all([db.foods.toArray(), db.food_nutrients.toArray()]);
    const by = Map.groupBy ? Map.groupBy(rows, (r) => r.foodId) : rows.reduce((m, r) => m.set(r.foodId, [...(m.get(r.foodId) ?? []), r]), new Map<string, FoodNutrientRow[]>());
    const full = scope === 'full';
    return {
      app: 'Poshan', description: 'Indian Food Diary', backupVersion: BACKUP_VERSION, scope, exportedAt: new Date().toISOString(),
      foods: foods.map((f) => ({ ...f, nutrition: Object.fromEntries((by.get(f.id) ?? []).map((r) => [r.basis, r.nutrients])) })),
      diaryEntries: full ? await db.food_diary.toArray() : [],
      recipes: full ? await db.recipes.toArray() : [],
      recipeIngredients: full ? await db.recipe_ingredients.toArray() : [],
      settings: full ? ((await db.user_settings.get('settings')) ?? DEFAULT_SETTINGS) : {},
    };
  });
}
export const countsOf = (b: Pick<BackupFile, 'foods' | 'diaryEntries' | 'recipes' | 'recipeIngredients'>): Counts =>
  ({ foods: b.foods.length, diaryEntries: b.diaryEntries.length, recipes: b.recipes.length, recipeIngredients: b.recipeIngredients.length });

export async function createBackup(scope: BackupFile['scope']) {
  const data = await readAll(getDb(), scope);
  const stamp = `${today()}-${new Date().toTimeString().slice(0, 5).replace(':', '')}`;
  return { data, json: JSON.stringify(data, null, 2), filename: `poshan-${scope === 'full' ? 'backup' : 'foods'}-${stamp}.json` };
}
/** Call only once the file has really been handed over, so reminders stay honest. */
export const recordExport = (b: { data: BackupFile; filename: string }) => write((db) => db.transaction('rw', db.data_backup_history, db.user_settings, async () => {
  const at = new Date().toISOString(), full = b.data.scope === 'full';
  await db.data_backup_history.put({ id: newId(), type: full ? 'export-full' : 'export-foods', at, filename: b.filename, counts: countsOf(b.data) });
  if (full) await db.user_settings.put({ ...((await db.user_settings.get('settings')) ?? DEFAULT_SETTINGS), lastFullExportAt: at });
}));

// ---------- reading a file ----------
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isPos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const one = <T extends string>(list: readonly T[], v: unknown): v is T => list.includes(v as T);
const iso = (v: unknown) => (isStr(v) && !Number.isNaN(Date.parse(v)) ? v : new Date(0).toISOString());

export type ParseResult = { ok: true; data: BackupFile; problems: string[]; duplicates: number; invalid: number } | { ok: false; error: string };

export function parseBackup(text: string): ParseResult {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'This file is not valid JSON. It may be damaged or incomplete.' }; }
  // Backups made before the app was named Poshan say IndianFoodDiary.
  if (!isObj(raw) || (raw.app !== 'Poshan' && raw.app !== 'IndianFoodDiary')) return { ok: false, error: 'This is not a Poshan backup.' };
  if (typeof raw.backupVersion !== 'number' || !Number.isInteger(raw.backupVersion) || raw.backupVersion < 1) return { ok: false, error: 'The backup version is missing or invalid.' };
  if (raw.backupVersion > BACKUP_VERSION) return { ok: false, error: `This backup was made by a newer version of the app (format ${raw.backupVersion}). Update the app, then try again.` };
  const scope = raw.scope === 'foods' ? 'foods' : 'full';
  const need = scope === 'full' ? ['foods', 'diaryEntries', 'recipes', 'recipeIngredients'] : ['foods'];
  const gone = need.filter((k) => !Array.isArray(raw[k]));
  if (gone.length) return { ok: false, error: `The backup is incomplete: ${gone.join(', ')} missing.` };
  if (scope === 'full' && !isObj(raw.settings)) return { ok: false, error: 'The backup is incomplete: settings missing.' };

  let duplicates = 0, invalid = 0;
  const problems: string[] = [];
  const take = <T,>(key: string, label: string, convert: (o: Obj) => T | string): T[] => {
    const seen = new Set<string>(), out: T[] = [];
    for (const item of (scope === 'foods' && key !== 'foods' ? [] : (raw[key] as unknown[]))) {
      const r = isObj(item) && isStr(item.id) ? convert(item) : 'no ID';
      if (typeof r === 'string') { invalid++; if (problems.length < 8) problems.push(`Skipped a ${label}: ${r}`); continue; }
      const id = (item as Obj).id as string;
      if (seen.has(id)) { duplicates++; if (problems.length < 8) problems.push(`Duplicate ${label} ID in the file; kept the first copy`); continue; }
      seen.add(id); out.push(r);
    }
    return out;
  };
  const profiles = (v: unknown) => cleanProfiles(isObj(v) ? Object.fromEntries(BASES.filter((b) => isObj(v[b])).map((b) => [b, v[b]])) : {});
  // Files can come from anyone, so only known fields of the right type get through. A stray object would otherwise crash every screen that shows it.
  const texts = (o: Obj, keys: string[]) => Object.fromEntries(keys.map((k) => [k, isStr(o[k]) ? (o[k] as string).slice(0, 20000) : undefined]).filter(([, v]) => v !== undefined));
  const nums = (o: Obj, keys: string[]) => Object.fromEntries(keys.filter((k) => isPos(o[k])).map((k) => [k, o[k]]));
  const servingOf = (v: unknown) => (isObj(v) ? { ...nums(v, ['size', 'weightG', 'volumeMl']), ...texts(v, ['description', 'pieceName']), ...(one(['g', 'ml', 'piece'] as const, v.unit) && { unit: v.unit }) } : {});
  const measure = (v: unknown) => (one(MEASUREMENTS, v) ? v : 'solid');
  const basis = (v: unknown) => (one(BASES, v) ? v : null);
  const stamps = (o: Obj) => ({ createdAt: iso(o.createdAt), updatedAt: iso(o.updatedAt) });

  const foods = take<FoodWithNutrition>('foods', 'food', (o) => !isStr(o.name) ? 'no name' : ({
    ...texts(o, ['id', 'name', 'brand', 'barcode', 'category', 'productQuantity', 'ingredients', 'allergens']), ...stamps(o), serving: servingOf(o.serving), nutrition: profiles(o.nutrition),
    ...(isObj(o.sourceData) && { sourceData: o.sourceData }), measurementType: measure(o.measurementType), preferredUnit: one(UNITS, o.preferredUnit) ? o.preferredUnit : 'g',
    verified: o.verified === true, nutritionSource: one(['user', 'label', 'openfoodfacts', 'usda', 'estimate'] as const, o.nutritionSource) ? o.nutritionSource : 'user',
    // Never let a backup file point the app at an arbitrary server.
    imageUrl: isStr(o.imageUrl) && /^https:\/\/([\w-]+\.)*openfoodfacts\.org\//.test(o.imageUrl) ? o.imageUrl : undefined,
  } as unknown as FoodWithNutrition));
  const diaryEntries = take<DiaryEntry>('diaryEntries', 'diary entry', (o) => !isStr(o.name) ? 'no name' : !isISODate(o.date) ? 'invalid date' : !isMeal(o.meal) ? 'unknown meal'
    : !isPos(o.quantity) || !one(UNITS, o.unit) ? 'invalid quantity' : !isObj(o.consumed) ? 'no nutrition snapshot'
    : ({ ...texts(o, ['id', 'date', 'meal', 'foodId', 'recipeId', 'name', 'brand', 'unit']), source: one(['quick', 'food', 'scan', 'recipe'] as const, o.source) ? o.source : 'quick', quantity: o.quantity, measurementType: measure(o.measurementType), basisUsed: basis(o.basisUsed), ...(Array.isArray(o.incomplete) && { incomplete: o.incomplete.filter((k) => one(NUTRIENT_KEYS, k)) }), ...stamps(o), serving: servingOf(o.serving), profiles: profiles(o.profiles), consumed: cleanNutrients(o.consumed), ...(isObj(o.overrides) && { overrides: cleanNutrients(o.overrides) }) } as unknown as DiaryEntry));
  const recipes = take<Recipe>('recipes', 'recipe', (o) => !isStr(o.name) ? 'no name' : !one(['ingredients', 'manual'] as const, o.method) ? 'unknown recipe type'
    : ({ ...texts(o, ['id', 'name', 'method']), ...nums(o, ['finishedWeightG', 'servings', 'servingSizeG']), ...stamps(o), preferredUnit: o.preferredUnit === 'serving' ? 'serving' : 'g', manualTotals: cleanNutrients(isObj(o.manualTotals) ? o.manualTotals : {}) } as unknown as Recipe));
  const rids = new Set(recipes.map((r) => r.id));
  const recipeIngredients = take<RecipeIngredient>('recipeIngredients', 'recipe ingredient', (o) => !rids.has(o.recipeId as string) ? 'its recipe is not in the file' : !isStr(o.name) || !isPos(o.quantity) || !one(UNITS, o.unit) || !isObj(o.consumed) ? 'incomplete'
    : ({ ...texts(o, ['id', 'recipeId', 'foodId', 'name', 'unit']), quantity: o.quantity, measurementType: measure(o.measurementType), snapshotAt: typeof o.snapshotAt === 'string' ? o.snapshotAt : '', serving: servingOf(o.serving), profiles: profiles(o.profiles), consumed: cleanNutrients(o.consumed), position: typeof o.position === 'number' ? o.position : 0 } as unknown as RecipeIngredient));
  const s = isObj(raw.settings) ? raw.settings : {};
  const settings: Partial<Settings> = {
    ...(isObj(s.goals) && { goals: cleanNutrients(s.goals) }),
    ...(typeof s.maintenanceCalories === 'number' && Number.isFinite(s.maintenanceCalories) && s.maintenanceCalories > 0 && { maintenanceCalories: s.maintenanceCalories }),
    ...(typeof s.backupReminderDays === 'number' && s.backupReminderDays >= 0 && { backupReminderDays: s.backupReminderDays }),
  };
  return { ok: true, duplicates, invalid, problems, data: { app: 'Poshan', description: 'Indian Food Diary', backupVersion: raw.backupVersion, scope, exportedAt: iso(raw.exportedAt), foods, diaryEntries, recipes, recipeIngredients, settings } };
}

// ---------- comparing and importing ----------
const canon = (v: unknown): string => JSON.stringify(v, (_, x) => (isObj(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
export interface Tally { added: number; same: number; conflict: number }
export interface ImportPreview { counts: Counts; foods: Tally; diaryEntries: Tally; recipes: Tally; dateRange?: { from: string; to: string } }
const ingredientsBy = (list: RecipeIngredient[], id: string) => list.filter((i) => i.recipeId === id).sort((a, b) => a.position - b.position);

function tally<T extends { id: string }>(incoming: T[], current: Map<string, T>, same: (a: T, b: T) => boolean): Tally {
  const t: Tally = { added: 0, same: 0, conflict: 0 };
  for (const x of incoming) { const c = current.get(x.id); t[!c ? 'added' : same(x, c) ? 'same' : 'conflict']++; }
  return t;
}
const index = <T extends { id: string }>(l: T[]) => new Map(l.map((x) => [x.id, x]));
const eq = (a: unknown, b: unknown) => canon(a) === canon(b);

export async function previewImport(b: BackupFile): Promise<ImportPreview> {
  const cur = await readAll(getDb(), 'full'), dates = b.diaryEntries.map((e) => e.date).sort();
  return {
    counts: countsOf(b), foods: tally(b.foods, index(cur.foods), eq), diaryEntries: tally(b.diaryEntries, index(cur.diaryEntries), eq),
    recipes: tally(b.recipes, index(cur.recipes), (x, y) => eq(x, y) && eq(ingredientsBy(b.recipeIngredients, x.id), ingredientsBy(cur.recipeIngredients, y.id))),
    ...(dates.length && { dateRange: { from: dates[0], to: dates.at(-1)! } }),
  };
}

export type ConflictRule = 'keep' | 'newer' | 'replace';
export interface ImportSummary { mode: 'merge' | 'restore'; added: Counts; updated: number; kept: number; removed: number; safetyBackupId?: string }

/** Adds what is missing. Records that exist with different content follow `rule`; the default keeps what is on this device. */
export async function mergeBackup(b: BackupFile, rule: ConflictRule = 'keep', includeSettings = false): Promise<ImportSummary> {
  return write((db) => db.transaction('rw', db.tables, async () => {
    const cur = await readAll(db, 'full');
    const sum: ImportSummary = { mode: 'merge', added: { foods: 0, diaryEntries: 0, recipes: 0, recipeIngredients: 0 }, updated: 0, kept: 0, removed: 0 };
    const decide = (inc: { updatedAt: string }, old: { updatedAt: string } | undefined, same: boolean) => {
      if (!old) return 'add';
      if (same) return 'skip';
      const go = rule === 'replace' || (rule === 'newer' && inc.updatedAt > old.updatedAt);
      if (go) sum.updated++; else sum.kept++;
      return go ? 'put' : 'skip';
    };
    const foods = index(cur.foods), diary = index(cur.diaryEntries), recipes = index(cur.recipes);
    for (const f of b.foods) { const o = foods.get(f.id), d = decide(f, o, !!o && eq(f, o)); if (d === 'add') sum.added.foods++; if (d !== 'skip') await putFoodRows(db, f); }
    for (const e of b.diaryEntries) { const o = diary.get(e.id), d = decide(e, o, !!o && eq(e, o)); if (d === 'add') sum.added.diaryEntries++; if (d !== 'skip') await db.food_diary.put(e); }
    for (const r of b.recipes) {
      const o = recipes.get(r.id), mine = ingredientsBy(b.recipeIngredients, r.id);
      const d = decide(r, o, !!o && eq(r, o) && eq(mine, ingredientsBy(cur.recipeIngredients, r.id)));
      if (d === 'skip') continue;
      if (d === 'add') { sum.added.recipes++; sum.added.recipeIngredients += mine.length; }
      await db.recipes.put(r);
      await db.recipe_ingredients.where('recipeId').equals(r.id).delete();
      await db.recipe_ingredients.bulkPut(mine);
    }
    if (includeSettings) await db.user_settings.put({ ...((await db.user_settings.get('settings')) ?? DEFAULT_SETTINGS), ...b.settings, updatedAt: new Date().toISOString() });
    await db.data_backup_history.put({ id: newId(), type: 'import', at: new Date().toISOString(), counts: { ...sum.added } });
    return sum;
  }));
}

/** Replaces current data. A complete safety copy is stored in the same transaction, so there is no moment without one. */
export async function restoreBackup(b: BackupFile): Promise<ImportSummary> {
  return write((db) => db.transaction('rw', db.tables, async () => {
    const before = await readAll(db, 'full'), full = b.scope === 'full', at = new Date().toISOString(), safetyBackupId = newId();
    await db.data_backup_history.put({ id: safetyBackupId, type: 'pre-restore', at, filename: `before-restore-${at.slice(0, 19).replace(/:/g, '')}.json`, counts: countsOf(before), payload: JSON.stringify(before) });
    const old = await db.data_backup_history.where('type').equals('pre-restore').sortBy('at');
    await db.data_backup_history.bulkDelete(old.slice(0, -3).map((h) => h.id));
    await Promise.all([db.foods.clear(), db.food_nutrients.clear()]);
    if (full) await Promise.all([db.food_diary.clear(), db.recipes.clear(), db.recipe_ingredients.clear()]);
    for (const f of b.foods) await putFoodRows(db, f);
    if (full) {
      await db.food_diary.bulkPut(b.diaryEntries);
      await db.recipes.bulkPut(b.recipes);
      await db.recipe_ingredients.bulkPut(b.recipeIngredients);
      await db.user_settings.put({ ...((await db.user_settings.get('settings')) ?? DEFAULT_SETTINGS), maintenanceCalories: undefined, ...b.settings, updatedAt: at });
    }
    const counts = countsOf(b), was = countsOf(before);
    await db.data_backup_history.put({ id: newId(), type: 'import', at, counts });
    return { mode: 'restore', added: counts, updated: 0, kept: 0, removed: was.foods + (full ? was.diaryEntries + was.recipes : 0), safetyBackupId };
  }));
}
