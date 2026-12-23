import { Plus, ScanBarcode, Search, Zap } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { listFoods, listRecipes, recentRefs } from '../db/repo';
import { commonBeside, searchWords } from '../lib/commonFoods';
import { recipeNutrition } from '../lib/nutrition';
import { fmtU, servingLabel } from '../lib/format';
import { go } from '../lib/route';
import { BASIS_LABEL, type FoodWithNutrition, type Meal, type RecipeWithIngredients } from '../lib/types';
import { foodLoggable, LogSheet, QuickAdd, recipeLoggable } from './diaryForms';
import { blankFood, FoodEditor } from './FoodEditor';
import { Button, Empty, Sheet, useLive, useUI } from './ui';

export const matches = (f: FoodWithNutrition, q: string) => { const hay = `${f.name} ${f.brand ?? ''} ${f.barcode ?? ''} ${searchWords(f.id)}`.toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w)); };
export function energyLine(f: Pick<FoodWithNutrition, 'nutrition' | 'serving'>) {
  const b = (['per100g', 'per100ml', 'perServing'] as const).find((x) => f.nutrition[x]?.calories !== undefined);
  return b ? `${fmtU(f.nutrition[b]!.calories, 'calories')} ${BASIS_LABEL[b].toLowerCase()}${b === 'perServing' && servingLabel(f.serving) ? ` (${servingLabel(f.serving)})` : ''}` : 'No calorie information';
}
export function SearchBox({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }) {
  return <div className="relative"><Search size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" /><input type="search" aria-label={placeholder} placeholder={placeholder} value={value} data-autofocus={autoFocus || undefined} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} className="control pl-10" /></div>;
}
type Item = { kind: 'food'; id: string; food: FoodWithNutrition } | { kind: 'recipe'; id: string; recipe: RecipeWithIngredients };

export function PickList({ q, recipes = true, common = true, onPick, empty }: { q: string; recipes?: boolean; common?: boolean; onPick: (i: Item) => void; empty: ReactNode }) {
  const data = useLive(async () => ({ foods: await listFoods(), recipes: recipes ? await listRecipes() : [], recent: await recentRefs() }), [recipes]);
  const items = useMemo(() => {
    if (!data) return [];
    const all: Item[] = [...data.foods.filter((f) => matches(f, q)).map((food) => ({ kind: 'food' as const, id: food.id, food })), ...data.recipes.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase())).map((recipe) => ({ kind: 'recipe' as const, id: recipe.id, recipe })),
      ...(common ? commonBeside(data.foods) : []).filter((f) => matches(f, q)).map((food) => ({ kind: 'food' as const, id: food.id, food }))];
    const rank = (i: Item) => { const n = data.recent.indexOf(i.id); return n < 0 ? 999 : n; };
    return all.sort((a, b) => rank(a) - rank(b));
  }, [data, q, common]);
  if (!data) return null;
  if (!items.length) return <>{empty}</>;
  return (
    <ul className="card divide-y divide-line overflow-hidden">
      {items.slice(0, 100).map((i) => (
        <li key={i.id}><button type="button" onClick={() => onPick(i)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-leaf-soft">
          <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{i.kind === 'food' ? i.food.name : i.recipe.name}</span>
            <span className="num block truncate text-[13px] text-muted">{i.kind === 'food' ? [i.food.brand, energyLine(i.food)].filter(Boolean).join(' · ') : `Recipe · ${recipeLine(i.recipe)}`}</span></span>
          <Plus size={20} className="shrink-0 text-leaf" />
        </button></li>
      ))}
    </ul>
  );
}
export function recipeLine(r: RecipeWithIngredients) {
  const n = recipeNutrition(r, r.ingredients);
  return n.per100g ? `${fmtU(n.per100g.calories, 'calories')} per 100 g` : n.perServing ? `${fmtU(n.perServing.calories, 'calories')} per serving` : 'Not enough information yet';
}

export function AddFood({ date, meal, close }: { date: string; meal: Meal; close: () => void }) {
  const { open } = useUI(), [q, setQ] = useState('');
  const quick = () => { close(); open((c) => <QuickAdd date={date} meal={meal} name={q} close={c} />); };
  const log = (item: Parameters<typeof LogSheet>[0]['item']) => { close(); open((c) => <LogSheet item={item} date={date} meal={meal} close={c} />); };
  return (
    <Sheet title="Add food" onClose={close}>
      <SearchBox value={q} onChange={setQ} placeholder="Search your foods and recipes" autoFocus />
      <div className="grid grid-cols-2 gap-3">
        <Button onClick={quick}><Zap size={18} className="text-leaf" />Quick Add</Button>
        <Button onClick={() => { close(); go('scan', { date, meal }); }}><ScanBarcode size={18} className="text-leaf" />Scan barcode</Button>
      </div>
      <PickList q={q} onPick={(i) => log(i.kind === 'food' ? foodLoggable(i.food) : recipeLoggable(i.recipe))}
        empty={<Empty title={q ? `Nothing matches “${q}”` : 'No saved foods yet'}>Use Quick Add to log it now without saving, or<div className="mt-3 flex justify-center"><Button onClick={() => open((c) => <FoodEditor food={blankFood({ name: q })} close={c} />)}>Create a saved food</Button></div></Empty>} />
    </Sheet>
  );
}
export function PickFood({ title, common, close, onPick }: { title: string; common?: boolean; close: () => void; onPick: (f: FoodWithNutrition) => void }) {
  const { open } = useUI(), [q, setQ] = useState('');
  return (
    <Sheet title={title} onClose={close}>
      <SearchBox value={q} onChange={setQ} placeholder="Search your foods" autoFocus />
      <PickList q={q} recipes={false} common={common} onPick={(i) => { if (i.kind === 'food') { close(); onPick(i.food); } }} empty={<Empty title="No matching food">Create it as a new food below.</Empty>} />
      <Button className="w-full" onClick={() => open((c) => <FoodEditor food={blankFood({ name: q })} close={c} />)}><Plus size={18} />Create a new food</Button>
    </Sheet>
  );
}
