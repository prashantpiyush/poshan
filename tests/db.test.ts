import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { DiaryDB } from '../src/db/db';
import { getDb, useDatabaseForTests } from '../src/db/storage';
import * as repo from '../src/db/repo';
import { createBackup, mergeBackup, parseBackup, previewImport, restoreBackup, type BackupFile } from '../src/db/backup';

let n = 0;
const fresh = async () => { const db = new DiaryDB(`t${n++}`); await db.open(); useDatabaseForTests(db); return db; };
const food = (name: string): repo.FoodInput => ({ name, measurementType: 'solid', preferredUnit: 'g', serving: { size: 20, unit: 'g' }, nutritionSource: 'user', verified: true, nutrition: { per100g: { calories: 480 }, perServing: { calories: 100 } } });
const entry = (date: string, o: Partial<repo.EntryInput> = {}): repo.EntryInput => ({ date, meal: 'lunch', source: 'quick', name: 'Dal', quantity: 1, unit: 'serving', measurementType: 'solid', serving: {}, profiles: { perServing: { calories: 200 } }, basisUsed: 'perServing', consumed: { calories: 200 }, ...o });
const parsed = (json: string) => { const r = parseBackup(json); if (!r.ok) throw new Error(r.error); return r; };
beforeEach(fresh);

describe('records', () => {
  it('editing or deleting a food leaves diary snapshots alone', async () => {
    const id = await repo.saveFood(food('Biscuit'));
    await repo.addEntry(entry('2026-12-23', { foodId: id, source: 'food', name: 'Biscuit', consumed: { calories: 48 } }));
    const before = await repo.entriesFor('2026-12-23');
    await repo.saveFood({ ...food('Renamed'), nutrition: { per100g: { calories: 1 } } }, id);
    expect((await repo.getFood(id))!.nutrition).toEqual({ per100g: { calories: 1 } });
    await repo.deleteFood(id);
    expect(await repo.entriesFor('2026-12-23')).toEqual(before); expect(await getDb().food_nutrients.count()).toBe(0);
  });
  it('Quick Add creates no food unless asked, and editing the entry leaves the food alone', async () => {
    await repo.addEntry(entry('2026-12-23')); expect(await getDb().foods.count()).toBe(0);
    await repo.addEntry(entry('2026-12-23', { name: 'Pulao' }), food('Pulao'));
    const e = (await repo.entriesFor('2026-12-23')).find((x) => x.name === 'Pulao')!;
    await repo.updateEntry({ ...e, name: 'Veg pulao – lunch', consumed: { calories: 5 } });
    expect((await repo.getFood(e.foodId!))!.name).toBe('Pulao');
  });
  it('deletes only the chosen date range', async () => {
    for (const d of ['2026-11-24', '2026-12-23', '2026-12-24']) await repo.addEntry(entry(d));
    await repo.saveFood(food('A'));
    expect(await repo.countBetween('2026-11-24', '2026-12-23')).toBe(2);
    await repo.deleteBetween('2026-11-24', '2026-12-23');
    expect((await repo.diaryBounds())?.first).toBe('2026-12-24'); expect(await getDb().foods.count()).toBe(1);
  });
  it('a schema upgrade keeps data', async () => {
    const db = await fresh(); await repo.addEntry(entry('2026-01-01')); db.close();
    class Next extends DiaryDB { constructor() { super(db.name); this.version(2).stores({ foods: 'id, name, barcode, category, updatedAt, brand' }); } }
    const next = new Next(); await next.open();
    expect(next.verno).toBe(2); expect(await next.food_diary.count()).toBe(1); next.close();
    expect(await Dexie.exists(db.name)).toBe(true);
  });
});

describe('backup', () => {
  const seed = async () => {
    const id = await repo.saveFood(food('Biscuit'));
    await repo.addEntry(entry('2026-12-23', { foodId: id }));
    await repo.saveRecipe({ name: 'Pulao', method: 'manual', finishedWeightG: 800, preferredUnit: 'g', manualTotals: { calories: 1200 } }, [
      { id: 'i1', name: 'Rice', quantity: 200, unit: 'g', serving: {}, profiles: {}, measurementType: 'solid', consumed: { calories: 700 }, snapshotAt: '' }]);
    await repo.updateSettings({ goals: { calories: 1800 }, maintenanceCalories: 2300 });
    return (await createBackup('full')).json;
  };
  it('round-trips into another installation', async () => {
    const json = await seed(); await fresh();
    await restoreBackup(parsed(json).data);
    const again = JSON.parse((await createBackup('full')).json) as BackupFile, orig = JSON.parse(json) as BackupFile;
    for (const k of ['foods', 'diaryEntries', 'recipes', 'recipeIngredients'] as const) expect(again[k]).toEqual(orig[k]);
    expect(again.settings.goals).toEqual({ calories: 1800 });
    expect(again.settings.maintenanceCalories).toBe(2300);
  });
  it('keeps remembered and edited dishes apart, and does not carry built-in ones', async () => {
    const kept = await repo.saveFood({ ...food('Schezwan noodles'), nutritionSource: 'estimate', verified: false }), mine = await repo.saveFood(food('Irani chai'), 'common:irani-chai');
    const { data } = parsed((await createBackup('full')).json); expect(data.foods).toHaveLength(2);
    await fresh(); await restoreBackup(data);
    expect(await repo.getFood(kept)).toMatchObject({ nutritionSource: 'estimate', verified: false }); expect(await repo.getFood(mine)).toMatchObject({ id: 'common:irani-chai', nutritionSource: 'user' });
  });
  it('merge keeps local edits by default and reports conflicts', async () => {
    const data = parsed(await seed()).data, f = data.foods[0];
    await repo.saveFood({ ...food('Mine') }, f.id);
    expect((await previewImport(data)).foods).toEqual({ added: 0, same: 0, conflict: 1 });
    expect(await mergeBackup(data)).toMatchObject({ kept: 1, updated: 0 }); expect((await repo.getFood(f.id))!.name).toBe('Mine');
    expect(await mergeBackup(data, 'newer')).toMatchObject({ kept: 1 });
    expect(await mergeBackup(data, 'replace')).toMatchObject({ updated: 1 }); expect((await repo.getFood(f.id))!.name).toBe('Biscuit');
  });
  it('restore stores a safety copy first; a foods-only file never touches the diary', async () => {
    await seed(); const foodsOnly = parsed((await createBackup('foods')).json).data;
    const s = await restoreBackup({ ...foodsOnly, foods: [] });
    expect(await getDb().food_diary.count()).toBe(1); expect(await getDb().recipes.count()).toBe(1); expect(await getDb().foods.count()).toBe(0);
    const safety = parsed((await getDb().data_backup_history.get(s.safetyBackupId!))!.payload!);
    expect(safety.data.foods).toHaveLength(1); expect(safety.data.diaryEntries).toHaveLength(1);
  });
  it('drops wrongly typed fields from a hostile file', async () => {
    const good = JSON.parse(await seed());
    Object.assign(good.diaryEntries[0], { brand: { a: 1 }, serving: { description: {}, size: 'x', pieceName: 'cup' }, evil: '<img>' }); Object.assign(good.foods[0], { category: ['x'], imageUrl: 'https://evil.test/x.png' });
    const { data } = parsed(JSON.stringify(good));
    expect(data.diaryEntries[0]).not.toHaveProperty('brand'); expect(data.diaryEntries[0]).not.toHaveProperty('evil'); expect(data.diaryEntries[0].serving).toEqual({ pieceName: 'cup' });
    expect(data.foods[0].category).toBeUndefined(); expect(data.foods[0].imageUrl).toBeUndefined();
  });
  it('rejects bad files and reports duplicates', async () => {
    const good = JSON.parse(await seed());
    const err = (o: unknown) => { const r = parseBackup(JSON.stringify(o)); return r.ok ? '' : r.error; };
    expect(parseBackup(JSON.stringify({ app: 'IndianFoodDiary', backupVersion: 1, scope: 'full', exportedAt: '2026-01-01T00:00:00.000Z', foods: [], diaryEntries: [], recipes: [], recipeIngredients: [], settings: {} })).ok).toBe(true); // made before the rename
    expect(parseBackup('{').ok).toBe(false); expect(err({ app: 'X' })).toContain('not a Poshan backup');
    expect(err({ ...good, backupVersion: 99 })).toContain('newer'); expect(err({ ...good, diaryEntries: undefined })).toContain('diaryEntries');
    const r = parsed(JSON.stringify({ ...good, foods: [...good.foods, ...good.foods, { id: 'x' }] }));
    expect(r).toMatchObject({ duplicates: 1, invalid: 1 }); expect(r.data.foods).toHaveLength(1);
  });
});
