import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { deleteRecipe, getFood, listFoods, listRecipes, newId, saveRecipe } from '../db/repo';
import { today } from '../lib/date';
import { fmt, fmtU, numStr, parseNum } from '../lib/format';
import { mealNow } from '../lib/meal';
import { calculate, recipeNutrition } from '../lib/nutrition';
import { NUTRIENTS, NUTRIENT_KEYS, type FoodWithNutrition, type RecipeIngredient, type RecipeWithIngredients, type Unit } from '../lib/types';
import { LogSheet, recipeLoggable } from '../components/diaryForms';
import { PickFood, recipeLine, SearchBox } from '../components/FoodPicker';
import { NutrientInputs, nutrientText, readNutrientText, unitOptions } from '../components/NutritionFields';
import { Button, cx, Empty, errorText, Field, IconButton, Note, NumField, PageHead, Segmented, SelectField, Sheet, useLive, useUI } from '../components/ui';

export function Recipes() {
  const ui = useUI(), all = useLive(listRecipes, []), [q, setQ] = useState('');
  const shown = (all ?? []).filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));
  const edit = (r?: RecipeWithIngredients) => ui.open((c) => <RecipeEditor recipe={r} close={c} />);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHead title="Recipes"><Button variant="primary" onClick={() => edit()}><Plus size={18} />New recipe</Button></PageHead>
      {!!all?.length && <div className="mb-4 max-w-xl"><SearchBox value={q} onChange={setQ} placeholder="Search recipes" /></div>}
      {all && !shown.length && <div className="card"><Empty title={all.length ? 'No recipes match' : 'No recipes yet'}>{!all.length && 'Build a dish from your foods, or type in its total nutrition and cooked weight.'}</Empty></div>}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((r) => (
          <li key={r.id} className="card flex overflow-hidden">
            <button type="button" onClick={() => edit(r)} className="min-w-0 flex-1 p-4 text-left hover:bg-canvas">
              <span className="block truncate font-medium">{r.name}</span><span className="num block text-[13px] text-muted">{recipeLine(r)}{r.finishedWeightG ? ` · ${fmt(r.finishedWeightG)} g cooked` : ''}</span>
              <span className="mt-1.5 inline-block rounded-full bg-leaf-soft px-2 py-0.5 text-xs font-medium text-leaf-dark">{r.method === 'ingredients' ? `${r.ingredients.length} ingredient${r.ingredients.length === 1 ? '' : 's'}` : 'Manual nutrition'}</span>
            </button>
            <button type="button" aria-label={`Add ${r.name} to diary`} title="Add to diary" onClick={() => ui.open((c) => <LogSheet item={recipeLoggable(r)} date={today()} meal={mealNow()} close={c} />)} className="grid w-13 shrink-0 place-items-center border-l border-line text-leaf hover:bg-leaf-soft"><Plus /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Row = Omit<RecipeIngredient, 'recipeId' | 'position' | 'consumed'> & { qty: string };
const rowFrom = (f: FoodWithNutrition, keep?: Row): Row => ({ id: keep?.id ?? newId(), foodId: f.id, name: f.name, quantity: 0, qty: keep?.qty ?? (f.preferredUnit === 'g' || f.preferredUnit === 'ml' ? '100' : '1'), unit: keep?.unit ?? f.preferredUnit, serving: f.serving, profiles: f.nutrition, measurementType: f.measurementType, snapshotAt: new Date().toISOString() });
const calcRow = (r: Row) => calculate(r.profiles, r.serving, parseNum(r.qty) ?? NaN, r.unit);

function RecipeEditor({ recipe, close }: { recipe?: RecipeWithIngredients; close: () => void }) {
  const ui = useUI();
  const [name, setName] = useState(recipe?.name ?? ''), [method, setMethod] = useState(recipe?.method ?? 'ingredients'), [weight, setWeight] = useState(numStr(recipe?.finishedWeightG)), [servings, setServings] = useState(numStr(recipe?.servings)), [size, setSize] = useState(numStr(recipe?.servingSizeG));
  const [pref, setPref] = useState(recipe?.preferredUnit ?? 'g'), [manual, setManual] = useState(() => nutrientText(recipe?.manualTotals)), [rows, setRows] = useState<Row[]>(() => recipe?.ingredients.map((i) => ({ ...i, qty: numStr(i.quantity) })) ?? []);
  const [error, setError] = useState<string>(), [version, setVersion] = useState(0);
  const touch = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => { fn(...a); setError(undefined); };
  const foods = useLive(listFoods, []);
  const outdated = rows.filter((r) => { const f = foods?.find((x) => x.id === r.foodId); return f && f.updatedAt > r.snapshotAt; });

  const calcs = rows.map(calcRow), { value: manualTotals, bad } = readNutrientText(manual);
  const shape = { method, finishedWeightG: parseNum(weight), servings: parseNum(servings), servingSizeG: parseNum(size), manualTotals };
  const out = recipeNutrition(shape, calcs.map((c) => ({ consumed: c.ok ? c.nutrients : {} })));
  const update = touch((id: string, p: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...p } : r))));
  const refresh = async () => { const next = await Promise.all(rows.map(async (r) => { const f = r.foodId && outdated.includes(r) ? await getFood(r.foodId) : undefined; return f ? rowFrom(f, r) : r; })); touch(setRows)(next); };

  const submit = async () => {
    if (!name.trim()) return setError('Enter a recipe name.');
    for (const [l, v] of [['Cooked weight', shape.finishedWeightG], ['Number of servings', shape.servings], ['Serving size', shape.servingSizeG]] as const) if (v !== undefined && !(v > 0)) return setError(`${l} must be a number above zero.`);
    if (method === 'manual' && bad.length) return setError(`${NUTRIENTS[bad[0]].label} is not a valid number.`);
    if (method === 'manual' && !Object.keys(manualTotals).length) return setError('Enter the total nutrition for the whole dish.');
    if (method === 'manual' && !shape.finishedWeightG && !shape.servings) return setError('Enter the cooked weight or the number of servings.');
    if (method === 'ingredients' && !rows.length) return setError('Add at least one ingredient.');
    const broken = calcs.findIndex((c, i) => (!c.ok && c.missing !== 'nutrition') || !(parseNum(rows[i].qty)! > 0));
    if (broken >= 0) { const c = calcs[broken]; return setError(`${rows[broken].name}: ${c.ok ? 'check the quantity.' : c.reason}`); }
    if (shape.servingSizeG && shape.finishedWeightG && shape.servingSizeG > shape.finishedWeightG) return setError('One serving cannot weigh more than the whole dish.');
    try {
      await saveRecipe({ name: name.trim(), ...shape, preferredUnit: pref }, rows.map(({ qty, ...r }, i) => { const c = calcs[i]; return { ...r, quantity: parseNum(qty)!, consumed: c.ok ? c.nutrients : {} }; }), recipe?.id);
      close(); ui.toast(recipe ? 'Recipe updated' : 'Recipe saved');
    } catch (e) { setError(errorText(e)); }
  };
  const remove = async () => { if (await ui.confirm({ title: `Delete ${recipe!.name}?`, body: 'Diary entries that used this recipe are kept.', confirm: 'Delete recipe', danger: true })) { try { await deleteRecipe(recipe!.id); close(); ui.toast('Recipe deleted'); } catch (e) { setError(errorText(e)); } } };

  return (
    <Sheet wide title={recipe ? 'Edit recipe' : 'New recipe'} onClose={close} onSubmit={submit} footer={<>{recipe && <Button className="text-danger" onClick={remove}>Delete</Button>}<Button type="submit" variant="primary" className="flex-1">Save recipe</Button></>}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="space-y-5">
          <Field label="Recipe name" required autoFocus={!recipe} value={name} onChange={touch(setName)} placeholder="e.g. Vegetable pulao" />
          <div className="space-y-2">
            <Segmented label="Nutrition method" value={method} onChange={touch(setMethod)} options={[{ value: 'ingredients', label: 'From ingredients' }, { value: 'manual', label: 'Enter totals' }]} />
            {recipe && method !== recipe.method && <Note tone="warn">This recipe will use {method === 'manual' ? 'the totals you type' : 'its ingredients'} once saved. {recipe.method === 'manual' ? 'Your typed totals' : 'The ingredients'} are kept, so you can switch back.</Note>}
          </div>
          {method === 'ingredients' ? (
            <section className="space-y-3" aria-label="Ingredients">
              {outdated.length > 0 && <Note tone="warn" action={<Button onClick={refresh}>Update</Button>}>{outdated.map((r) => r.name).join(', ')} changed in Foods since being added here.</Note>}
              {rows.length > 0 && <ul className="card divide-y divide-line">{rows.map((r, i) => { const c = calcs[i]; return (
                <li key={r.id} className="space-y-2 p-3">
                  <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-[15px] font-medium">{r.name}</span><span className="num text-sm text-muted">{c.ok ? fmtU(c.nutrients.calories, 'calories') : '–'}</span><IconButton label={`Remove ${r.name}`} onClick={() => touch(setRows)(rows.filter((x) => x.id !== r.id))}><Trash2 size={18} /></IconButton></div>
                  <div className="grid grid-cols-2 gap-2"><input aria-label={`${r.name} quantity`} inputMode="decimal" className="control" value={r.qty} onChange={(e) => update(r.id, { qty: e.target.value })} />
                    <select aria-label={`${r.name} unit`} className="control" value={r.unit} onChange={(e) => update(r.id, { unit: e.target.value as Unit })}>{unitOptions(r.serving).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                  {!c.ok && <p className="text-[13px] text-warn">{c.reason}</p>}
                </li>); })}</ul>}
              <Button className="w-full" onClick={() => ui.open((c) => <PickFood title="Add ingredient" close={c} onPick={(f) => touch(setRows)([...rows, rowFrom(f)])} />)}><Plus size={18} />Add ingredient</Button>
            </section>
          ) : (
            <section className="space-y-3" aria-label="Total nutrition">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Nutrition for the whole dish</h3>{rows.length > 0 && <Button variant="ghost" onClick={async () => { if (Object.keys(manualTotals).length && !(await ui.confirm({ title: 'Replace typed totals?', body: 'The totals you typed will be replaced by the ones calculated from the ingredients.', confirm: 'Replace' }))) return; touch(setManual)(nutrientText(recipeNutrition({ ...shape, method: 'ingredients' }, calcs.map((c) => ({ consumed: c.ok ? c.nutrients : {} }))).totals)); setVersion(version + 1); }}>Copy from ingredients</Button>}</div>
              <NutrientInputs key={version} value={manual} onChange={touch(setManual)} />
            </section>
          )}
          <section className="grid grid-cols-2 gap-3" aria-label="Weight and servings">
            <NumField className="col-span-2" label="Total cooked weight" unit="g" value={weight} onChange={touch(setWeight)} hint="Weigh the finished dish, without the pot." />
            <NumField label="Number of servings" value={servings} onChange={touch(setServings)} placeholder="optional" />
            <NumField label="Serving size" unit="g" value={size} onChange={touch(setSize)} placeholder={!size && shape.finishedWeightG && shape.servings ? fmt(shape.finishedWeightG / shape.servings) : 'optional'} />
            <SelectField className="col-span-2" label="Usually logged in" value={pref} onChange={touch(setPref)} options={[['g', 'grams (g)'], ['serving', 'servings']]} />
          </section>
        </div>
        <aside className="card h-fit p-4 md:sticky md:top-0" aria-label="Calculated nutrition">
          <h3 className="font-semibold">Calculated</h3>
          <table className="num mt-2 w-full text-[13px]"><thead><tr className="text-right text-muted"><th /><th className="pb-1 font-normal">Total</th><th className="pb-1 font-normal">100 g</th><th className="pb-1 font-normal">Serving</th></tr></thead>
            <tbody>{NUTRIENT_KEYS.map((k) => <tr key={k} className={cx('border-t border-line text-right', k === 'calories' && 'font-semibold')}><th scope="row" className="py-1.5 text-left font-normal text-muted">{NUTRIENTS[k].short}</th><td>{fmt(out.totals[k], k)}{out.incomplete.includes(k) && '*'}</td><td data-testid={`per100-${k}`}>{fmt(out.per100g?.[k], k)}</td><td data-testid={`serving-${k}`}>{fmt(out.perServing?.[k], k)}</td></tr>)}</tbody></table>
          {out.incomplete.length > 0 && <p className="mt-2 text-[13px] text-muted">* An ingredient has no value for this nutrient.</p>}
          {!out.per100g && Object.keys(out.totals).length > 0 && <p className="mt-2 text-[13px] text-muted">Add the cooked weight to get per-100 g values.</p>}
        </aside>
      </div>
      {error && <Note tone="error">{error}</Note>}
    </Sheet>
  );
}
