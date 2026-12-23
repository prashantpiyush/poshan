import { ScanText } from 'lucide-react';
import { useState } from 'react';
import { findByBarcode, saveFood, type FoodInput } from '../db/repo';
import { normalizeBarcode } from '../lib/barcode';
import { servingLabel } from '../lib/format';
import { BASES, BASIS_LABEL, NUTRIENT_KEYS, type Basis, type FoodWithNutrition, type Profiles, type Serving, type Unit } from '../lib/types';
import { LabelScanner } from './LabelScanner';
import { fitBasis, fromForm, Fold, MeasurementField, ProfileFields, ServingFields, toForm, unitOptions } from './NutritionFields';
import { Button, Check, errorText, Field, Note, SelectField, Sheet, useUI } from './ui';

export const CATEGORIES = ['Grains & rice', 'Roti & breads', 'Dal & pulses', 'Vegetables', 'Fruits', 'Dairy', 'Eggs, meat & fish', 'Snacks & namkeen', 'Biscuits & bakery', 'Sweets & mithai', 'Beverages', 'Dry fruits & nuts', 'Oils & ghee', 'Sauces & pickles', 'Ready to eat', 'Other'];
export const blankFood = (p: Partial<FoodInput> = {}): FoodInput => ({ name: '', measurementType: 'solid', preferredUnit: 'g', serving: {}, nutrition: {}, nutritionSource: 'user', verified: true, ...p });

/** Which existing profiles would lose values if `next` were applied. */
export const clashes = (cur: Profiles, next: Profiles): Basis[] => BASES.filter((b) => cur[b] && next[b] && NUTRIENT_KEYS.some((k) => cur[b]![k] !== undefined && next[b]![k] !== undefined && cur[b]![k] !== next[b]![k]));
export function mergeLabel<T extends { nutrition: Profiles; serving: Serving }>(food: T, label: { profiles: Profiles; serving: Serving }, replace: boolean): T {
  const nutrition: Profiles = { ...food.nutrition };
  for (const b of BASES) if (label.profiles[b]) nutrition[b] = replace ? { ...nutrition[b], ...label.profiles[b] } : { ...label.profiles[b], ...nutrition[b] };
  const useServing = !!label.serving.size && (replace || !food.serving.size);
  // A new size makes the old weight, volume and description wrong, so they do not carry over.
  return { ...food, nutrition, serving: useServing ? { ...label.serving, ...(food.serving.pieceName && { pieceName: food.serving.pieceName }) } : food.serving };
}
export async function askMerge<T extends { nutrition: Profiles; serving: Serving }>(ui: ReturnType<typeof useUI>, food: T, label: { profiles: Profiles; serving: Serving }): Promise<T> {
  const hit = clashes(food.nutrition, label.profiles), servingHit = !!food.serving.size && !!label.serving.size && (food.serving.size !== label.serving.size || food.serving.unit !== label.serving.unit);
  if (!hit.length && !servingHit) return mergeLabel(food, label, true);
  const what = [...hit.map((b) => BASIS_LABEL[b].toLowerCase() + ' values'), ...(servingHit ? ['serving size'] : [])].join(' and ');
  return mergeLabel(food, label, await ui.confirm({ title: 'Replace existing information?', body: `This food already has different ${what}. Replace them with the values you just checked, or keep them and only fill in what is missing?`, confirm: 'Replace', cancel: 'Keep existing' }));
}

/** Edits a stored food (`food.id`) or creates a new one. */
export function FoodEditor({ food, close, onSaved }: { food: FoodInput | FoodWithNutrition; close: () => void; onSaved?: (id: string) => void }) {
  const ui = useUI(), id = 'id' in food ? food.id : undefined;
  const [f, setFRaw] = useState<FoodInput>(() => { const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = food as FoodWithNutrition; return rest; });
  const [form, setFormRaw] = useState(() => toForm(food.measurementType, food.serving, food.nutrition)), [basis, setBasis] = useState<Basis>(food.nutrition.per100g ? 'per100g' : food.nutrition.per100ml ? 'per100ml' : food.nutrition.perServing ? 'perServing' : 'per100g');
  const [error, setError] = useState<string>(), [formKey, setFormKey] = useState(0);
  const set = (p: Partial<FoodInput>) => { setFRaw((x) => ({ ...x, ...p })); setError(undefined); };
  const setForm = (x: typeof form) => { setFormRaw(x); setError(undefined); };
  const read = fromForm(form);

  const scan = () => ui.open((c) => <LabelScanner close={c} onUse={async (label) => {
    const merged = await askMerge(ui, { nutrition: read.profiles, serving: read.serving }, label);
    setForm(toForm(form.measurementType, merged.serving, merged.nutrition)); set({ nutritionSource: 'label', verified: true });
    const b = BASES.find((x) => label.profiles[x]); if (b) setBasis(b);
    setFormKey((k) => k + 1);
  }} />);

  const submit = async () => {
    if (!f.name.trim()) return setError('Enter a food name.');
    if (read.error) return setError(read.error);
    let barcode: string | undefined;
    if (f.barcode?.trim()) { const b = normalizeBarcode(f.barcode); if (!b.ok) return setError(`Barcode: ${b.reason}`); barcode = b.code; }
    const txt = (s?: string) => s?.trim() || undefined;
    const out: FoodInput = { ...f, name: f.name.trim(), brand: txt(f.brand), category: txt(f.category), ingredients: txt(f.ingredients), allergens: txt(f.allergens), barcode, measurementType: form.measurementType, serving: read.serving, nutrition: read.profiles };
    try {
      const twin = barcode && (await findByBarcode(barcode));
      if (twin && twin.id !== id && !(await ui.confirm({ title: 'Barcode already saved', body: `“${twin.name}” already uses this barcode. Save this as a separate food anyway?`, confirm: 'Save separately' }))) return;
      const saved = await saveFood(out, id);
      close(); ui.toast(id ? 'Food updated' : 'Food saved'); onSaved?.(saved);
    } catch (e) { setError(errorText(e)); }
  };
  const listId = 'food-categories';
  return (
    <Sheet title={id ? 'Edit food' : 'New food'} onClose={close} onSubmit={submit} footer={<><Button onClick={scan}><ScanText size={18} />Scan label</Button><Button type="submit" variant="primary" className="flex-1">Save food</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Food name" required autoFocus={!id && !f.name} value={f.name} onChange={(name) => set({ name })} className="sm:col-span-2" />
        <Field label="Brand" value={f.brand ?? ''} onChange={(brand) => set({ brand })} />
        <Field label="Category" list={listId} value={f.category ?? ''} onChange={(category) => set({ category })} />
        <datalist id={listId}>{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
        <Field label="Barcode" inputMode="numeric" pattern="[0-9]*" value={f.barcode ?? ''} onChange={(barcode) => set({ barcode })} className="sm:col-span-2" />
        <MeasurementField form={form} setForm={setForm} onPick={(preferredUnit) => set({ preferredUnit })} />
        <SelectField<Unit> label="Preferred entry unit" value={f.preferredUnit} onChange={(preferredUnit) => set({ preferredUnit })} options={unitOptions(form.serving)} />
      </div>
      <section className="space-y-3"><h3 className="font-semibold">Serving size</h3><ServingFields form={form} setForm={setForm} /></section>
      <section className="space-y-3"><h3 className="font-semibold">Nutrition</h3><ProfileFields key={formKey} form={form} setForm={setForm} basis={basis} setBasis={setBasis} onMove={(to) => set({ preferredUnit: fitBasis(to, form.measurementType).preferredUnit })} /></section>
      {id && <Fold title="Ingredients and allergens" hint={f.allergens || undefined}>
        <div className="space-y-3">
          <label className="block text-sm font-medium">Ingredients<textarea className="control mt-1 font-normal" rows={4} value={f.ingredients ?? ''} onChange={(e) => set({ ingredients: e.target.value })} /></label>
          <Field label="Allergens" value={f.allergens ?? ''} onChange={(allergens) => set({ allergens })} placeholder="e.g. Gluten, milk" />
        </div>
      </Fold>}
      <Check checked={f.verified} onChange={(verified) => set({ verified })}>I have checked these values</Check>
      {id && <p className="text-[13px] text-muted">Past diary entries keep the values they were logged with. {servingLabel(read.serving) ? '' : 'Without a serving size, this food can only be logged in units you have values for.'}</p>}
      {error && <Note tone="error">{error}</Note>}
    </Sheet>
  );
}
