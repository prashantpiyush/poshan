import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { addEntry, deleteEntry, getEntry, getFood, restoreEntry, updateEntry, type EntryInput, type FoodInput } from '../db/repo';
import { amountRatio, calculate, cleanNutrients, type CalcResult } from '../lib/nutrition';
import { COMMON_FOODS, toEdit } from '../lib/commonFoods';
import { fmt, fmtAbout, fmtU, numStr, parseNum, servingLabel } from '../lib/format';
import { BASES, BASIS_LABEL, MEALS, MEAL_LABEL, NUTRIENT_KEYS, type Basis, type DiaryEntry, type FoodWithNutrition, type Meal, type MeasurementType, type NutrientKey, type Nutrients, type Profiles, type RecipeWithIngredients, type Serving, type Unit } from '../lib/types';
import { recipeNutrition } from '../lib/nutrition';
import { Button, Check, errorText, Field, Note, NumField, Segmented, SelectField, Sheet, useUI } from './ui';
import { FoodEditor } from './FoodEditor';
import { calcRow, consumedOf, IngredientRows, rowsProblem, toIngredients, type Row } from './Ingredients';
import { fromForm, Fold, MeasurementField, NutrientInputs, nutrientText, ProfileFields, readNutrientText, ServingFields, toForm, unitOptions, type NutrientText } from './NutritionFields';

/** All four meals in view. It starts on the meal the user came from, or the usual one for the time of day. */
const MealPicker = ({ value, onChange }: { value: Meal; onChange: (m: Meal) => void }) => <div><p aria-hidden className="mb-1.5 text-sm font-medium">Meal</p><Segmented label="Meal" value={value} onChange={onChange} options={MEALS.map((m) => ({ value: m, label: MEAL_LABEL[m] }))} /></div>;

export function Preview({ r }: { r: CalcResult }) {
  return (
    <div className="num min-w-0 flex-1" aria-live="polite" data-testid="preview">
      <div className="text-xl font-semibold">{r.ok ? fmtU(r.nutrients.calories, 'calories') : '– kcal'}</div>
      <div className="truncate text-[13px] text-muted">{r.ok ? `P ${fmt(r.nutrients.protein)} · C ${fmt(r.nutrients.carbs)} · F ${fmt(r.nutrients.fat)} g` : 'Calculated as you type'}</div>
    </div>
  );
}

// ---------- Quick Add ----------
const BASIS_FOR: Record<Unit, Basis> = { g: 'per100g', ml: 'per100ml', serving: 'perServing', piece: 'perServing' };
export function QuickAdd({ date, meal: initialMeal, name: initialName = '', close }: { date: string; meal: Meal; name?: string; close: () => void }) {
  const { toast } = useUI();
  const [name, setName] = useState(initialName), [qty, setQty] = useState('1'), [unit, setUnitRaw] = useState<Unit>('serving'), [meal, setMeal] = useState(initialMeal);
  const [form, setFormRaw] = useState(() => toForm()), [basis, setBasisRaw] = useState<Basis>('perServing'), [save, setSave] = useState(false);
  const [how, setHow] = useState<'values' | 'ingredients'>('values'), [rows, setRows] = useState<Row[]>([]), [makes, setMakes] = useState('1'), [ate, setAte] = useState('1');
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const setForm = (f: typeof form) => { setFormRaw(f); setError(undefined); };
  // The unit and the nutrition basis always match, so a serving size is never needed here.
  const setUnit = (u: Unit) => {
    setUnitRaw(u); setBasisRaw(BASIS_FOR[u]); setError(undefined);
    const weighed = (x: Unit) => x === 'g' || x === 'ml';
    if (weighed(u) !== weighed(unit) && (qty === '1' || qty === '100')) setQty(weighed(u) ? '100' : '1');
  };
  const setBasis = (b: Basis) => { if (b !== basis) setUnit(b === 'per100g' ? 'g' : b === 'per100ml' ? 'ml' : 'serving'); };
  const { profiles, error: formError } = fromForm(form), quantity = parseNum(qty) ?? NaN;
  const serving: Serving = unit === 'piece' ? { size: 1, unit: 'piece' } : {};
  const calc = calculate({ [basis]: profiles[basis] }, serving, quantity, unit);
  const elsewhere = !profiles[basis] ? BASES.find((b) => profiles[b]) : undefined;
  const elsewhereText = elsewhere && `Your values are under “${BASIS_LABEL[elsewhere]}”. Enter them under “${BASIS_LABEL[basis]}”, or switch back.`;

  const calcs = rows.map(calcRow), dish = { method: 'ingredients' as const, servings: parseNum(makes), manualTotals: {} }, built = recipeNutrition(dish, consumedOf(calcs));
  const eaten = parseNum(ate) ?? NaN, builtCalc = calculate(built.profiles, {}, eaten, 'serving');
  const submitBuilt = async () => {
    if (!name.trim()) return setError('Enter a food name.');
    const problem = rowsProblem(rows, calcs);
    if (problem) return setError(problem);
    if (!(dish.servings! > 0)) return setError('Servings in the dish must be a number above zero.');
    if (!(eaten > 0)) return setError('Servings you ate must be a number above zero.');
    setBusy(true);
    const entry: EntryInput = { date, meal, source: save ? 'recipe' : 'quick', name, quantity: eaten, unit: 'serving', measurementType: 'solid', serving: {}, profiles: built.profiles, basisUsed: builtCalc.ok ? builtCalc.basis : null, consumed: builtCalc.ok ? builtCalc.nutrients : {}, ...(built.incomplete.length && { incomplete: built.incomplete }) };
    try { await addEntry(entry, undefined, save ? { recipe: { name: name.trim(), ...dish, preferredUnit: 'serving' }, ingredients: toIngredients(rows, calcs) } : undefined); close(); toast(save ? 'Added to diary and saved to Recipes' : `Added to ${MEAL_LABEL[meal]}`); } catch (e) { setError(errorText(e)); setBusy(false); }
  };

  const submit = async () => {
    if (how === 'ingredients') return submitBuilt();
    if (!name.trim()) return setError('Enter a food name.');
    if (formError) return setError(formError);
    if (!(quantity > 0)) return setError('Enter a quantity greater than zero.');
    if (elsewhereText) return setError(elsewhereText);
    setBusy(true);
    const entry: EntryInput = { date, meal, source: 'quick', name, quantity, unit, measurementType: form.measurementType, serving, profiles, basisUsed: calc.ok ? calc.basis : null, consumed: calc.ok ? calc.nutrients : {} };
    const food: FoodInput | undefined = save ? { name: name.trim(), measurementType: form.measurementType, preferredUnit: unit, serving, nutrition: profiles, nutritionSource: 'user', verified: true } : undefined;
    try { await addEntry(entry, food); close(); toast(save ? 'Added to diary and saved to Foods' : `Added to ${MEAL_LABEL[meal]}`); } catch (e) { setError(errorText(e)); setBusy(false); }
  };
  return (
    <Sheet title="Quick Add" onClose={close} onSubmit={submit} footer={<><Preview r={how === 'ingredients' ? builtCalc : calc} /><Button type="submit" variant="primary" disabled={busy}>Add to Diary</Button></>}>
      <Field label="Food name" required autoFocus value={name} onChange={(v) => { setName(v); setError(undefined); }} placeholder="e.g. Homemade vegetable pulao" />
      <Segmented label="How to add nutrition" value={how} onChange={(v) => { setHow(v); setError(undefined); }} options={[{ value: 'values', label: 'Enter values' }, { value: 'ingredients', label: 'From ingredients' }]} />
      {how === 'ingredients' ? <>
        <section className="space-y-3" aria-label="Ingredients">
          {!rows.length && <p className="text-sm text-muted">Add what went into the dish. Calories and macros are added up for you.</p>}
          <IngredientRows rows={rows} calcs={calcs} setRows={(f) => { setRows(f); setError(undefined); }} />
        </section>
        <div className="grid grid-cols-2 gap-3">
          <NumField label="Servings in the dish" required value={makes} onChange={(v) => { setMakes(v); setError(undefined); }} />
          <NumField label="Servings you ate" required value={ate} onChange={(v) => { setAte(v); setError(undefined); }} />
        </div>
        {built.incomplete.length > 0 && <p className="text-[13px] text-muted">Some ingredients have no data for a few nutrients, so those totals may be low.</p>}
      </> : <>
      <div className="grid grid-cols-2 gap-3">
        <NumField label="Quantity" required value={qty} onChange={setQty} />
        <SelectField label="Unit" value={unit} onChange={setUnit} options={unitOptions(form.serving)} />
      </div>
      <ProfileFields form={form} setForm={setForm} basis={basis} setBasis={setBasis} />
      {unit === 'piece' && <p className="text-[13px] text-muted">Enter the values for one piece.</p>}
      {elsewhereText && <Note tone="warn">{elsewhereText}</Note>}
      <MeasurementField form={form} setForm={setForm} onPick={setUnit} />
      </>}
      <MealPicker value={meal} onChange={setMeal} />
      <Check checked={save} onChange={setSave}>{how === 'ingredients' ? 'Also save this as a recipe, to log or change later.' : 'Also save this food to my food database.'}</Check>
      {error && <Note tone="error">{error}</Note>}
    </Sheet>
  );
}

// ---------- logging something that already has nutrition ----------
export interface Loggable {
  source: 'food' | 'scan' | 'recipe';
  foodId?: string; recipeId?: string; name: string; brand?: string;
  measurementType: MeasurementType; preferredUnit: Unit; serving: Serving; profiles: Profiles; incomplete?: NutrientKey[];
}
export const foodLoggable = (f: FoodWithNutrition): Loggable => ({ source: 'food', foodId: f.id, name: f.name, brand: f.brand, measurementType: f.measurementType, preferredUnit: f.preferredUnit, serving: f.serving, profiles: f.nutrition });
/** A new food under another name, with the values of a similar one. */
const asFood = (name: string, f: FoodWithNutrition): FoodInput => ({ name, category: f.category, measurementType: f.measurementType, preferredUnit: f.preferredUnit, serving: f.serving, nutrition: f.nutrition, nutritionSource: 'estimate', verified: false });
export function similarLoggable(name: string, f: FoodWithNutrition): Loggable { const { foodId: _, brand: _b, ...rest } = foodLoggable(f); return { ...rest, name }; }
export function recipeLoggable(r: RecipeWithIngredients): Loggable {
  const n = recipeNutrition(r, r.ingredients);
  return { source: 'recipe', recipeId: r.id, name: r.name, measurementType: 'solid', preferredUnit: n.per100g ? r.preferredUnit : 'serving', serving: n.serving, profiles: n.profiles, incomplete: n.incomplete };
}
const startQty = (u: Unit, s: Serving) => (u === 'g' ? numStr(s.weightG ?? 100) : u === 'ml' ? numStr(s.volumeMl ?? 100) : u === 'piece' ? '1' : '1');

const entryFor = ({ preferredUnit: _, ...ref }: Loggable, date: string, meal: Meal, quantity: number, unit: Unit, serving: Serving, calc: CalcResult): EntryInput =>
  ({ ...ref, date, meal, quantity, unit, serving, basisUsed: calc.ok ? calc.basis : null, consumed: calc.ok ? calc.nutrients : {} });

/** Logs the usual amount without a form. Anything that cannot be calculated that way goes to the form instead. */
export async function logNow(ui: ReturnType<typeof useUI>, item: Loggable, date: string, meal: Meal, about = false) {
  const unit = item.preferredUnit, quantity = parseNum(startQty(unit, item.serving)) ?? NaN, calc = calculate(item.profiles, item.serving, quantity, unit);
  if (!calc.ok) return ui.open((c) => <LogSheet item={item} date={date} meal={meal} close={c} />);
  try {
    const id = await addEntry(entryFor(item, date, meal, quantity, unit, item.serving, calc)), kcal = calc.nutrients.calories;
    ui.toast(`${item.name} added${kcal === undefined ? '' : ` · ${about ? fmtAbout(kcal) : fmtU(kcal, 'calories')}`}`, { label: 'Change', run: async () => { const entry = await getEntry(id); if (entry) ui.open((c) => <EditEntry entry={entry} close={c} />); } });
  } catch (e) { ui.toast(errorText(e)); }
}

/** `like`: the name typed is not in the list, and the values come from this similar food. */
export function LogSheet({ item, like, date: d0, meal: m0, close, onDone }: { item: Loggable; like?: FoodWithNutrition; date: string; meal: Meal; close: () => void; onDone?: (date: string) => void }) {
  const ui = useUI(), { toast } = ui, [remember, setRemember] = useState(true);
  const [unit, setUnit] = useState(item.preferredUnit), [qty, setQty] = useState(startQty(item.preferredUnit, item.serving));
  const [date, setDate] = useState(d0), [meal, setMeal] = useState(m0), [form, setForm] = useState(() => toForm(item.measurementType, item.serving, item.profiles));
  const [askServing, setAskServing] = useState(false), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const read = fromForm(form), serving = askServing ? read.serving : item.serving, quantity = parseNum(qty) ?? NaN;
  const calc = calculate(item.profiles, serving, quantity, unit);
  const stuck = !calc.ok && calc.missing !== 'quantity' && calc.missing !== 'nutrition';
  if (stuck && !askServing) setAskServing(true);
  const pickUnit = (u: Unit) => { if (qty === startQty(unit, serving)) setQty(startQty(u, serving)); setUnit(u); };
  const submit = async () => {
    if (!(quantity > 0)) return setError('Enter a quantity greater than zero.');
    if (stuck) return setError(calc.reason);
    if (askServing && read.error) return setError(read.error);
    if (!date) return setError('Choose a date.');
    setBusy(true);
    try {
      await addEntry(entryFor(item, date, meal, quantity, unit, serving, calc), like && remember ? asFood(item.name, like) : undefined);
      close(); toast(like && remember ? `Added to ${MEAL_LABEL[meal]} and remembered` : `Added to ${MEAL_LABEL[meal]}`); onDone?.(date);
    } catch (e) { setError(errorText(e)); setBusy(false); }
  };
  /** Changes the food itself, then carries on logging it with the new values. */
  const editFood = async () => {
    const food = like ? { ...asFood(item.name, like), nutritionSource: 'user' as const, verified: true } : item.foodId ? (await getFood(item.foodId)) ?? COMMON_FOODS.find((f) => f.id === item.foodId) : undefined;
    if (!food) return toast('This food is no longer in your list');
    ui.open((c) => <FoodEditor food={'id' in food ? toEdit(food) : food} close={c} onSaved={async (id) => { const saved = await getFood(id); close(); if (saved) ui.open((c2) => <LogSheet item={foodLoggable(saved)} date={date} meal={meal} close={c2} onDone={onDone} />); }} />);
  };
  return (
    <Sheet title={item.name} onClose={close} onSubmit={submit} footer={<><Preview r={calc} /><Button type="submit" variant="primary" disabled={busy}>Add to Diary</Button></>}>
      <p className="text-sm text-muted">{[item.brand, item.source === 'recipe' ? 'Recipe' : undefined, servingLabel(item.serving) && `1 serving = ${servingLabel(item.serving)}`].filter(Boolean).join(' · ') || 'No serving size set'}</p>
      {like && <Note>Using the values of {like.name} as an estimate.</Note>}
      <MealPicker value={meal} onChange={setMeal} />
      <div className="grid grid-cols-2 gap-3">
        <NumField label="Quantity" required autoFocus value={qty} onFocus={(e) => e.target.select()} onChange={(v) => { setQty(v); setError(undefined); }} />
        <SelectField label="Unit" value={unit} onChange={pickUnit} options={unitOptions(serving)} />
        <div className="col-span-2"><Field label="Date" type="date" value={date} onChange={setDate} /></div>
      </div>
      {!calc.ok && calc.missing === 'nutrition' && <Note tone="warn">This food has no nutrition values. It will be logged without calories.</Note>}
      {stuck && <Note tone="warn">{calc.reason}</Note>}
      {like && <Check checked={remember} onChange={setRemember}>Remember this dish</Check>}
      {askServing && <Fold open title="Serving size for this entry"><ServingFields form={form} setForm={setForm} /></Fold>}
      {calc.ok && <NutrientList n={calc.nutrients} />}
      {calc.ok && <p className="text-[13px] text-muted">Calculated from {BASIS_LABEL[calc.basis].toLowerCase()} values.{!!item.incomplete?.length && ' Some ingredients have no data for a few nutrients, so those totals may be low.'}</p>}
      {item.source === 'food' && <Button className="w-full" onClick={editFood}><Pencil size={16} />Edit usual values</Button>}
      {error && <Note tone="error">{error}</Note>}
    </Sheet>
  );
}
export function NutrientList({ n }: { n: Nutrients }) {
  return (
    <dl className="card num grid grid-cols-1 px-4 py-1 sm:grid-cols-2 sm:gap-x-8">
      {NUTRIENT_KEYS.map((k) => <div key={k} className="flex justify-between border-b border-line py-2 text-sm last:border-0"><dt className="text-muted">{LABELS[k]}</dt><dd className="font-medium">{fmtU(n[k], k)}</dd></div>)}
    </dl>
  );
}
const LABELS: Record<NutrientKey, string> = { calories: 'Calories', protein: 'Protein', carbs: 'Carbohydrates', sugar: 'Total sugar', addedSugar: 'Added sugar', fat: 'Total fat', saturatedFat: 'Saturated fat', transFat: 'Trans fat', fibre: 'Dietary fibre', sodium: 'Sodium' };

// ---------- editing an entry (its snapshot only) ----------
export function EditEntry({ entry, close }: { entry: DiaryEntry; close: () => void }) {
  const { toast } = useUI();
  const [name, setName] = useState(entry.name), [qty, setQty] = useState(numStr(entry.quantity)), [unit, setUnit] = useState(entry.unit), [meal, setMeal] = useState(entry.meal), [date, setDate] = useState(entry.date);
  const [form, setFormRaw] = useState(() => toForm(entry.measurementType, entry.serving, entry.profiles)), [formTouched, setTouched] = useState(false);
  const [basis, setBasis] = useState<Basis>(entry.basisUsed ?? 'perServing'), [typed, setTyped] = useState<NutrientText>({}), [error, setError] = useState<string>();
  const setForm = (f: typeof form) => { setFormRaw(f); setTouched(true); };

  const read = fromForm(form), serving = formTouched ? read.serving : entry.serving, profiles = formTouched ? read.profiles : entry.profiles;
  const quantity = parseNum(qty) ?? NaN, calc = calculate(profiles, serving, quantity, unit);
  const ratio = amountRatio(serving, entry, { quantity, unit });
  // Values corrected by hand earlier scale with the amount; the rest is recalculated from the snapshot.
  const earlier: Nutrients = {};
  if (ratio !== undefined) for (const k of NUTRIENT_KEYS) { const v = entry.overrides?.[k]; if (v !== undefined) earlier[k] = v * ratio; }
  const base: Nutrients = calc.ok ? { ...calc.nutrients, ...earlier } : ratio !== undefined && !formTouched ? Object.fromEntries(Object.entries(entry.consumed).map(([k, v]) => [k, v * ratio])) : { ...earlier };
  const typedKeys = Object.keys(typed) as NutrientKey[], { value: typedVals, bad } = readNutrientText(typed);
  const final: Nutrients = { ...base };
  for (const k of typedKeys) { if (typedVals[k] === undefined) delete final[k]; else final[k] = typedVals[k]; }
  const stuck = !calc.ok && calc.missing !== 'quantity' && calc.missing !== 'nutrition' && !Object.keys(final).length;

  const submit = async () => {
    if (!name.trim()) return setError('Enter a food name.');
    if (!(quantity > 0)) return setError('Enter a quantity greater than zero.');
    if (!date) return setError('Choose a date.');
    if (formTouched && read.error) return setError(read.error);
    if (bad.length) return setError(`${LABELS[bad[0]]} is not a valid number.`);
    if (stuck && !calc.ok) return setError(calc.reason);
    const overrides = cleanNutrients({ ...earlier, ...typedVals });
    for (const k of typedKeys) if (typedVals[k] === undefined) delete overrides[k];
    const { overrides: _old, ...rest } = entry;
    try {
      await updateEntry({ ...rest, name, quantity, unit, meal, date, serving, profiles, basisUsed: calc.ok ? calc.basis : entry.basisUsed, consumed: cleanNutrients(final), ...(Object.keys(overrides).length && { overrides }), incomplete: entry.incomplete?.filter((k) => !(k in overrides)) });
      close(); toast('Entry updated');
    } catch (e) { setError(errorText(e)); }
  };
  const remove = async () => { try { await deleteEntry(entry.id); close(); toast('Entry deleted', { label: 'Undo', run: () => void restoreEntry(entry) }); } catch (e) { setError(errorText(e)); } };
  return (
    <Sheet title="Edit entry" onClose={close} onSubmit={submit} footer={<><Button onClick={remove} className="text-danger">Delete</Button><Button type="submit" variant="primary" className="flex-1">Save changes</Button></>}>
      <Field label="Food name" required value={name} onChange={setName} />
      <div className="grid grid-cols-2 gap-3">
        <NumField label="Quantity" required value={qty} onChange={setQty} />
        <SelectField label="Unit" value={unit} onChange={setUnit} options={unitOptions(serving)} />
        <div className="col-span-2"><Field label="Date" type="date" value={date} onChange={setDate} /></div>
      </div>
      <MealPicker value={meal} onChange={setMeal} />
      {!calc.ok && calc.missing !== 'nutrition' && calc.missing !== 'quantity' && <Note tone="warn">{calc.reason}</Note>}
      <section className="space-y-3">
        <div><h3 className="font-semibold">Nutrition in this entry</h3><p className="text-[13px] text-muted">Updates with the quantity. Type over a value to correct it here only.</p></div>
        <NutrientInputs value={{ ...rounded(base), ...typed }} onChange={(v) => { const b = rounded(base), t: NutrientText = {}; for (const k of NUTRIENT_KEYS) if (k in typed || (v[k] ?? '') !== (b[k] ?? '')) t[k] = v[k] ?? ''; setTyped(t); }} />
        {typedKeys.length > 0 && <Button variant="ghost" onClick={() => setTyped({})}>Undo my corrections</Button>}
      </section>
      <Fold title="Serving size and label values" open={!calc.ok && calc.missing !== 'nutrition' && calc.missing !== 'quantity'}>
        <div className="space-y-5"><ServingFields form={form} setForm={setForm} /><ProfileFields form={form} setForm={setForm} basis={basis} setBasis={setBasis} /></div>
      </Fold>
      <p className="text-[13px] text-muted">Changes stay in this diary entry. Your saved foods and recipes are not affected.</p>
      {error && <Note tone="error">{error}</Note>}
    </Sheet>
  );
}
const rounded = (n: Nutrients) => nutrientText(Object.fromEntries(Object.entries(n).map(([k, v]) => [k, Number(v.toFixed(2))])));
