import { Plus, Trash2 } from 'lucide-react';
import { newId } from '../db/repo';
import { fmtU, parseNum } from '../lib/format';
import { calculate, type CalcResult } from '../lib/nutrition';
import type { FoodWithNutrition, RecipeIngredient, Unit } from '../lib/types';
import { PickFood } from './FoodPicker';
import { unitOptions } from './NutritionFields';
import { Button, IconButton, useUI } from './ui';

/** The ingredient list shared by the recipe form and Quick Add. */
export type Row = Omit<RecipeIngredient, 'recipeId' | 'position' | 'consumed'> & { qty: string };
export const rowFrom = (f: FoodWithNutrition, keep?: Row): Row => ({ id: keep?.id ?? newId(), foodId: f.id, name: f.name, quantity: 0, qty: keep?.qty ?? (f.preferredUnit === 'g' || f.preferredUnit === 'ml' ? '100' : '1'), unit: keep?.unit ?? f.preferredUnit, serving: f.serving, profiles: f.nutrition, measurementType: f.measurementType, snapshotAt: new Date().toISOString() });
export const calcRow = (r: Row) => calculate(r.profiles, r.serving, parseNum(r.qty) ?? NaN, r.unit);
export const consumedOf = (calcs: CalcResult[]) => calcs.map((c) => ({ consumed: c.ok ? c.nutrients : {} }));
/** What stops this list from being saved, in words for the user. */
export function rowsProblem(rows: Row[], calcs: CalcResult[]): string | undefined {
  if (!rows.length) return 'Add at least one ingredient.';
  const broken = calcs.findIndex((c, i) => (!c.ok && c.missing !== 'nutrition') || !(parseNum(rows[i].qty)! > 0));
  if (broken < 0) return undefined;
  const c = calcs[broken]; return `${rows[broken].name}: ${c.ok ? 'check the quantity.' : c.reason}`;
}
export const toIngredients = (rows: Row[], calcs: CalcResult[]) => rows.map(({ qty, ...r }, i) => { const c = calcs[i]; return { ...r, quantity: parseNum(qty)!, consumed: c.ok ? c.nutrients : {} }; });

export function IngredientRows({ rows, calcs, setRows }: { rows: Row[]; calcs: CalcResult[]; setRows: (f: (rows: Row[]) => Row[]) => void }) {
  const ui = useUI(), update = (id: string, p: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...p } : r)));
  return (
    <>
      {rows.length > 0 && <ul className="card divide-y divide-line">{rows.map((r, i) => { const c = calcs[i]; return (
        <li key={r.id} className="space-y-2 p-3">
          <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-[15px] font-medium">{r.name}</span><span className="num text-sm text-muted">{c.ok ? fmtU(c.nutrients.calories, 'calories') : '–'}</span><IconButton label={`Remove ${r.name}`} onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))}><Trash2 size={18} /></IconButton></div>
          <div className="grid grid-cols-2 gap-2"><input aria-label={`${r.name} quantity`} inputMode="decimal" className="control" value={r.qty} onChange={(e) => update(r.id, { qty: e.target.value })} />
            <select aria-label={`${r.name} unit`} className="control" value={r.unit} onChange={(e) => update(r.id, { unit: e.target.value as Unit })}>{unitOptions(r.serving).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          {!c.ok && <p className="text-[13px] text-warn">{c.reason}</p>}
        </li>); })}</ul>}
      <Button className="w-full" onClick={() => ui.open((c) => <PickFood title="Add ingredient" close={c} onPick={(f) => setRows((all) => [...all, rowFrom(f)])} />)}><Plus size={18} />Add ingredient</Button>
    </>
  );
}
