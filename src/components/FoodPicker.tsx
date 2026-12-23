import { ChevronRight, Plus, ScanBarcode, Search, Zap } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { listFoods, listRecipes, recentRefs } from '../db/repo';
import { commonBeside, COOKING_INGREDIENTS, isBuiltIn, searchWords } from '../lib/commonFoods';
import { recipeNutrition } from '../lib/nutrition';
import { fmtAbout, fmtU, amountLabel, servingLabel } from '../lib/format';
import { inOrder, matchesText, similar } from '../lib/search';
import { go } from '../lib/route';
import { BASIS_LABEL, type FoodWithNutrition, type Meal, type RecipeWithIngredients } from '../lib/types';
import { foodLoggable, logNow, LogSheet, QuickAdd, recipeLoggable, similarLoggable, type Loggable } from './diaryForms';
import { blankFood, FoodEditor } from './FoodEditor';
import { Button, Empty, Sheet, useLive, useUI } from './ui';

export const matches = (f: FoodWithNutrition, q: string) => matchesText(`${f.name} ${f.brand ?? ''} ${f.barcode ?? ''} ${searchWords(f.id)}`, q);
export function energyLine(f: Pick<FoodWithNutrition, 'nutrition' | 'serving'> & Partial<Pick<FoodWithNutrition, 'nutritionSource'>>) {
  const s = f.serving, whole = f.nutrition.perServing?.calories;
  if (f.nutritionSource === 'estimate' && whole !== undefined && s.size && s.unit) return `${amountLabel(s.size, s.unit, s)} · ${fmtAbout(whole)} · Estimate`;
  const b = (['per100g', 'per100ml', 'perServing'] as const).find((x) => f.nutrition[x]?.calories !== undefined);
  return b ? `${fmtU(f.nutrition[b]!.calories, 'calories')} ${BASIS_LABEL[b].toLowerCase()}${b === 'perServing' && servingLabel(f.serving) ? ` (${servingLabel(f.serving)})` : ''}` : 'No calorie information';
}
export function SearchBox({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }) {
  return <div className="relative"><Search size={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" /><input type="search" aria-label={placeholder} placeholder={placeholder} value={value} data-autofocus={autoFocus || undefined} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} className="control pl-10" /></div>;
}
type Item = { kind: 'food'; id: string; food: FoodWithNutrition } | { kind: 'recipe'; id: string; recipe: RecipeWithIngredients };

export function PickList({ q, recipes = true, common = true, ingredients, onPick, onAdd, onSimilar, empty }: { q: string; recipes?: boolean; common?: boolean; /** Also offers raw basics, before the dishes. */ ingredients?: boolean; onPick: (i: Item) => void; /** Shows a separate + that logs at once. */ onAdd?: (i: Item) => void; /** Offers the closest foods when nothing matches. */ onSimilar?: (f: FoodWithNutrition) => void; empty: ReactNode }) {
  const data = useLive(async () => ({ foods: await listFoods(), recipes: recipes ? await listRecipes() : [], recent: await recentRefs() }), [recipes]);
  const items = useMemo(() => {
    if (!data) return [];
    const all: Item[] = [...data.foods.filter((f) => matches(f, q)).map((food) => ({ kind: 'food' as const, id: food.id, food })), ...data.recipes.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase())).map((recipe) => ({ kind: 'recipe' as const, id: recipe.id, recipe })),
      ...[...(ingredients ? COOKING_INGREDIENTS : []), ...(common ? commonBeside(data.foods) : [])].filter((f) => matches(f, q)).map((food) => ({ kind: 'food' as const, id: food.id, food }))];
    return inOrder(all, q, data.recent, (i) => (i.kind === 'food' ? { name: i.food.name, builtIn: isBuiltIn(i.food) } : { name: i.recipe.name, builtIn: false }));
  }, [data, q, common, ingredients]);
  const close = useMemo(() => (data && onSimilar && !items.length ? similar(q, [...data.foods, ...commonBeside(data.foods)].map((f) => ({ item: f, text: `${f.name} ${searchWords(f.id)}` }))) : []), [data, q, items, !onSimilar]);
  if (!data) return null;
  if (!items.length) return (
    <>
      {close.length > 0 && <section aria-label="Similar dishes"><h3 className="mb-2 text-sm font-medium">Not in the list. Use a similar dish?</h3>
        <ul className="card divide-y divide-line overflow-hidden">{close.map((f) => <li key={f.id}><button type="button" onClick={() => onSimilar!(f)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-leaf-soft"><span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{f.name}</span><span className="num block truncate text-[13px] text-muted">{energyLine(f)}</span></span><ChevronRight size={20} className="shrink-0 text-muted" /></button></li>)}</ul></section>}
      {empty}
    </>
  );
  return (
    <ul className="card divide-y divide-line overflow-hidden">
      {items.slice(0, 100).map((i) => (
        <li key={i.id} className="flex"><button type="button" onClick={() => onPick(i)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left hover:bg-leaf-soft">
          <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{i.kind === 'food' ? i.food.name : i.recipe.name}</span>
            <span className="num block truncate text-[13px] text-muted">{i.kind === 'food' ? [i.food.brand, energyLine(i.food)].filter(Boolean).join(' · ') : `Recipe · ${recipeLine(i.recipe)}`}</span></span>
          {!onAdd && <Plus size={20} className="shrink-0 text-leaf" />}
        </button>
        {onAdd && <button type="button" aria-label={`Add ${i.kind === 'food' ? i.food.name : i.recipe.name} now`} title="Add the usual amount" onClick={() => onAdd(i)} className="grid w-13 shrink-0 place-items-center border-l border-line text-leaf hover:bg-leaf-soft"><Plus size={22} /></button>}</li>
      ))}
    </ul>
  );
}
export function recipeLine(r: RecipeWithIngredients) {
  const n = recipeNutrition(r, r.ingredients);
  return n.per100g ? `${fmtU(n.per100g.calories, 'calories')} per 100 g` : n.perServing ? `${fmtU(n.perServing.calories, 'calories')} per serving` : 'Not enough information yet';
}

export function AddFood({ date, meal, close }: { date: string; meal: Meal; close: () => void }) {
  const ui = useUI(), { open } = ui, [q, setQ] = useState(''), typed = q.trim();
  const quick = () => { close(); open((c) => <QuickAdd date={date} meal={meal} name={typed} close={c} />); };
  const loggable = (i: Item) => (i.kind === 'food' ? foodLoggable(i.food) : recipeLoggable(i.recipe));
  const log = (item: Loggable, like?: FoodWithNutrition) => { close(); open((c) => <LogSheet item={item} like={like} date={date} meal={meal} close={c} />); };
  return (
    <Sheet title="Add food" onClose={close}>
      <SearchBox value={q} onChange={setQ} placeholder="Search foods and recipes" autoFocus />
      <div className="grid grid-cols-2 gap-3">
        <Button onClick={quick}><Zap size={18} className="text-leaf" />Quick Add</Button>
        <Button onClick={() => { close(); go('scan', { date, meal }); }}><ScanBarcode size={18} className="text-leaf" />Scan barcode</Button>
      </div>
      <PickList q={q} onPick={(i) => log(loggable(i))} onAdd={(i) => { close(); void logNow(ui, loggable(i), date, meal, i.kind === 'food' && i.food.nutritionSource === 'estimate'); }}
        onSimilar={(f) => log(similarLoggable(typed[0].toUpperCase() + typed.slice(1), f), f)}
        empty={<Empty title={q ? `Nothing matches “${q}”` : 'No saved foods yet'}>Enter the calories yourself with Quick Add, or save it as a new food.<div className="mt-3 flex flex-wrap justify-center gap-2">{typed && <Button variant="primary" onClick={quick}><Zap size={18} />Quick Add “{typed}”</Button>}<Button onClick={() => open((c) => <FoodEditor food={blankFood({ name: q })} close={c} />)}>Create a saved food</Button></div></Empty>} />
    </Sheet>
  );
}
export function PickFood({ title, common = true, close, onPick }: { title: string; /** Built-in foods and raw basics too, not only saved foods. */ common?: boolean; close: () => void; onPick: (f: FoodWithNutrition) => void }) {
  const { open } = useUI(), [q, setQ] = useState('');
  return (
    <Sheet title={title} onClose={close}>
      <SearchBox value={q} onChange={setQ} placeholder="Search your foods" autoFocus />
      <PickList q={q} recipes={false} common={common} ingredients={common} onPick={(i) => { if (i.kind === 'food') { close(); onPick(i.food); } }} empty={<Empty title="No matching food">Create it as a new food below.</Empty>} />
      <Button className="w-full" onClick={() => open((c) => <FoodEditor food={blankFood({ name: q })} close={c} />)}><Plus size={18} />Create a new food</Button>
    </Sheet>
  );
}
