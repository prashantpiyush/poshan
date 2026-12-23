import { Pencil, Plus, ScanBarcode, ScanLine, ScanText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { deleteFood, listFoods, saveFood } from '../db/repo';
import { commonBeside, isBuiltIn, isCommon, toEdit } from '../lib/commonFoods';
import { today } from '../lib/date';
import { fmt, servingLabel, unitLabel } from '../lib/format';
import { mealNow } from '../lib/meal';
import { go } from '../lib/route';
import { BASES, BASIS_LABEL, NUTRIENTS, NUTRIENT_KEYS, type Food, type FoodWithNutrition } from '../lib/types';
import { foodLoggable, LogSheet } from '../components/diaryForms';
import { askMerge, blankFood, FoodEditor } from '../components/FoodEditor';
import { energyLine, matches, PickFood, SearchBox } from '../components/FoodPicker';
import { LabelScanner, type VerifiedLabel } from '../components/LabelScanner';
import { Button, Empty, FAB, errorText, PageHead, Sheet, useLive, useUI } from '../components/ui';

export function Foods() {
  const ui = useUI(), foods = useLive(listFoods, []), [q, setQ] = useState(''), [cat, setCat] = useState('');
  const common = useMemo(() => commonBeside(foods ?? []), [foods]);
  const cats = useMemo(() => [...new Set([...(foods ?? []), ...common].map((f) => f.category).filter((c): c is string => !!c))].sort(), [foods, common]);
  const fits = (f: FoodWithNutrition) => matches(f, q) && (!cat || f.category === cat);
  const shown = (foods ?? []).filter(fits), shownCommon = foods ? common.filter(fits) : [];
  const create = (p?: Partial<FoodWithNutrition>) => ui.open((c) => <FoodEditor food={blankFood({ name: q, ...p })} close={c} />);
  const saveLabel = (label: VerifiedLabel) => ui.open((c) => (
    <Sheet small title="Save these values" onClose={c}>
      <div className="grid gap-3">
        <Button variant="primary" onClick={() => { c(); const ml = !!label.profiles.per100ml; create({ nutrition: label.profiles, serving: label.serving, nutritionSource: 'label', measurementType: ml ? 'liquid' : 'solid', preferredUnit: ml ? 'ml' : label.profiles.per100g ? 'g' : 'serving' }); }}>Create a new food</Button>
        <Button onClick={() => { c(); ui.open((c2) => <PickFood common={false} title="Add to which food?" close={c2} onPick={async (f) => { const { id, createdAt: _c, updatedAt: _u, ...rest } = await askMerge(ui, f, label); try { await saveFood({ ...rest, nutritionSource: 'label', verified: true }, id); ui.toast(`${f.name} updated`); } catch (e) { ui.toast(errorText(e)); } }} />); }}>Add to an existing food</Button>
      </div>
    </Sheet>
  ));
  const choose = (title: string, byHand: boolean) => ui.open((c) => (
    <Sheet small title={title} onClose={c}>
      <div className="grid gap-3">
        {byHand && <Button className="min-h-14 justify-start" onClick={() => { c(); create(); }}><Pencil size={22} className="text-leaf" />Enter by hand</Button>}
        <Button className="min-h-14 justify-start" onClick={() => { c(); go('scan'); }}><ScanBarcode size={22} className="text-leaf" />{byHand ? 'Scan barcode' : 'Barcode'}</Button>
        <Button className="min-h-14 justify-start" onClick={() => { c(); ui.open((c2) => <LabelScanner close={c2} onUse={saveLabel} />); }}><ScanText size={22} className="text-leaf" />{byHand ? 'Scan nutrition label' : 'Nutrition label'}</Button>
      </div>
    </Sheet>
  ));
  const chooseScan = () => choose('What do you want to scan?', false);
  const list = (items: FoodWithNutrition[]) => (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {items.map((f) => (
        <li key={f.id} className="card flex overflow-hidden">
          <button type="button" onClick={() => ui.open((c) => <FoodDetail food={f} close={c} />)} className="flex min-w-0 flex-1 items-center gap-3 p-3.5 text-left hover:bg-canvas">
            <Thumb food={f} />
            <span className="min-w-0"><span className="block truncate font-medium">{f.name}</span><span className="block truncate text-[13px] text-muted">{[f.brand, f.category].filter(Boolean).join(' · ') || `Logged in ${unitLabel(f.preferredUnit, f.serving)}`}</span><span className="num block truncate text-[13px] text-muted">{energyLine(f)}</span></span>
          </button>
          <button type="button" aria-label={`Add ${f.name} to diary`} title="Add to diary" onClick={() => ui.open((c) => <LogSheet item={foodLoggable(f)} date={today()} meal={mealNow()} close={c} />)} className="grid w-13 shrink-0 place-items-center border-l border-line text-leaf hover:bg-leaf-soft"><Plus /></button>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="mx-auto max-w-6xl">
      <button type="button" aria-label="Scan" onClick={chooseScan} className={FAB}><ScanLine size={26} /></button>
      <PageHead title="Foods"><Button className="max-lg:hidden" onClick={chooseScan}><ScanLine size={18} />Scan</Button><Button variant="primary" onClick={() => choose('Add a new food', true)}><Plus size={18} />New food</Button></PageHead>
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_14rem]">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, brand or barcode" />
        <select aria-label="Category" className="control" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      {foods && !shown.length && (!shownCommon.length || (!foods.length && !q && !cat)) && <div className="card"><Empty title={foods.length || q || cat ? 'No foods match' : 'Your food database is empty'}>{foods.length || q || cat ? 'Try another name, or clear the category.' : 'Save foods you eat often, or scan a packet. You can also log anything with Quick Add without saving it here.'}</Empty></div>}
      {list(shown)}
      {!!shownCommon.length && <><h2 className="mt-6 mb-3 text-lg font-semibold">Common dishes, fruits and nuts</h2>{list(shownCommon)}</>}
    </div>
  );
}
export function Thumb({ food, big }: { food: Pick<Food, 'name' | 'imageUrl'>; big?: boolean }) {
  const [bad, setBad] = useState(false), size = big ? 'size-24' : 'size-12';
  return food.imageUrl && !bad ? <img src={food.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} className={`${size} shrink-0 rounded-[10px] border border-line bg-white object-contain`} />
    : <span aria-hidden className={`${size} grid shrink-0 place-items-center rounded-[10px] bg-leaf-soft text-lg font-semibold text-leaf-dark`}>{(food.name.trim()[0] ?? '?').toUpperCase()}</span>;
}
export function ProfileTable({ food }: { food: Pick<FoodWithNutrition, 'nutrition' | 'serving'> }) {
  const cols = BASES.filter((b) => food.nutrition[b]);
  if (!cols.length) return <p className="card p-4 text-sm text-muted">No nutrition values yet.</p>;
  return (
    <div className="card overflow-x-auto"><table className="num w-full text-sm">
      <thead><tr className="border-b border-line text-left"><th className="px-4 py-2.5 font-medium">Nutrition</th>{cols.map((b) => <th key={b} className="px-4 py-2.5 text-right font-medium">{BASIS_LABEL[b]}</th>)}</tr></thead>
      <tbody>{NUTRIENT_KEYS.map((k) => <tr key={k} className="border-b border-line last:border-0"><th scope="row" className="px-4 py-2 text-left font-normal text-muted">{NUTRIENTS[k].label}</th>{cols.map((b) => <td key={b} className="px-4 py-2 text-right">{fmt(food.nutrition[b]![k], k === 'calories' || k === 'sodium' ? 'protein' : k)}{food.nutrition[b]![k] !== undefined && ` ${NUTRIENTS[k].unit}`}</td>)}</tr>)}</tbody>
    </table></div>
  );
}
export const SOURCE_LABEL = { user: 'Entered by you', label: 'Nutrition label', openfoodfacts: 'Open Food Facts', usda: 'USDA FoodData Central (average values)', estimate: 'Estimate for a typical portion' };
export function FoodFacts({ food }: { food: Omit<FoodWithNutrition, 'id' | 'createdAt' | 'updatedAt'> }) {
  const rows: [string, string | undefined][] = [['Barcode', food.barcode], ['Pack size', food.productQuantity], ['Serving', servingLabel(food.serving)], ['Logged in', unitLabel(food.preferredUnit, food.serving)], ['Source', food.nutritionSource === 'usda' || food.nutritionSource === 'estimate' ? SOURCE_LABEL[food.nutritionSource] : `${SOURCE_LABEL[food.nutritionSource]} · ${food.verified ? 'checked by you' : 'not checked yet'}`], ['Ingredients', food.ingredients], ['Allergens', food.allergens]];
  return <dl className="space-y-2 text-sm">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-2"><dt className="text-muted">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>;
}
function FoodDetail({ food, close }: { food: FoodWithNutrition; close: () => void }) {
  const ui = useUI(), builtIn = isBuiltIn(food), replaced = !builtIn && isCommon(food.id);
  const remove = async () => { if (await ui.confirm({ title: `Delete ${food.name}?`, body: `${replaced ? 'Your version will be removed and the built-in values come back.' : 'It will be removed from your food database.'} Diary entries and recipes that used it are kept.`, confirm: 'Delete food', danger: true })) { try { await deleteFood(food.id); close(); ui.toast('Food deleted'); } catch (e) { ui.toast(errorText(e)); } } };
  return (
    <Sheet title={food.name} onClose={close} footer={<>{!builtIn && <Button className="text-danger" onClick={remove}>Delete</Button>}<Button onClick={() => { close(); ui.open((c) => <FoodEditor food={toEdit(food)} close={c} />); }}><Pencil size={16} />Edit</Button><Button variant="primary" className="flex-1" onClick={() => { close(); ui.open((c) => <LogSheet item={foodLoggable(food)} date={today()} meal={mealNow()} close={c} />); }}>Add to Diary</Button></>}>
      <div className="flex items-center gap-4"><Thumb food={food} big /><div><p className="font-semibold">{food.name}</p><p className="text-sm text-muted">{[food.brand, food.category].filter(Boolean).join(' · ')}</p></div></div>
      <ProfileTable food={food} /><FoodFacts food={food} />
    </Sheet>
  );
}
