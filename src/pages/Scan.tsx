import { ArrowLeft, ImageUp, Pencil, RefreshCw, ScanText } from 'lucide-react';
import { useRef, useState } from 'react';
import { findByBarcode, getFood, isMeal, saveFood } from '../db/repo';
import { normalizeBarcode } from '../lib/barcode';
import { isISODate, today } from '../lib/date';
import { mealNow } from '../lib/meal';
import { lookupProduct } from '../lib/off';
import { go, goBack } from '../lib/route';
import { readBarcodePhoto } from '../lib/scanner';
import { BASES, BASIS_LABEL, type Basis, type FoodWithNutrition } from '../lib/types';
import { fitBasis } from '../components/NutritionFields';
import { Camera } from '../components/Camera';
import { foodLoggable, LogSheet, QuickAdd } from '../components/diaryForms';
import { askMerge, blankFood, FoodEditor } from '../components/FoodEditor';
import { LabelScanner } from '../components/LabelScanner';
import { Button, errorText, Field, IconButton, Note, Segmented, useUI } from '../components/ui';
import { FoodFacts, ProfileTable, Thumb } from './Foods';

type State = { s: 'idle' } | { s: 'busy'; code: string } | { s: 'product'; food: FoodWithNutrition; warnings: string[] } | { s: 'missing'; code: string; message?: string };

export function Scan({ params }: { params: URLSearchParams }) {
  const ui = useUI(), d = params.get('date'), m = params.get('meal'), date = isISODate(d) ? d : today(), meal = isMeal(m) ? m : mealNow();
  const [st, setSt] = useState<State>({ s: 'idle' }), [code, setCode] = useState(''), [error, setError] = useState<string>(), busy = useRef(false);

  const show = async (id: string, warnings: string[] = []) => { const food = await getFood(id); setSt(food ? { s: 'product', food, warnings } : { s: 'idle' }); };
  const lookup = async (raw: string, format?: string) => {
    if (busy.current) return;
    const b = normalizeBarcode(raw, format);
    if (!b.ok) return setError(b.reason);
    busy.current = true; setError(undefined); setSt({ s: 'busy', code: b.code });
    try {
      const local = await findByBarcode(b.code);
      if (local) return setSt({ s: 'product', food: local, warnings: [] });
      const r = await lookupProduct(b.code);
      if (r.status !== 'found') return setSt({ s: 'missing', code: b.code, message: r.status === 'error' ? r.message : undefined });
      // Every scanned product is kept, so the next scan needs no request.
      const id = await saveFood({ ...r.draft, name: r.draft.name || `Product ${b.code}` });
      await show(id, r.warnings);
    } catch (e) { setSt({ s: 'idle' }); setError(e instanceof Error ? e.message : String(e)); } finally { busy.current = false; }
  };
  const fromPhoto = async (f: File) => { setError(undefined); try { const hit = await readBarcodePhoto(f); if (hit) void lookup(hit.text, hit.format); else setError('No barcode was found in that photo. Try a closer, sharper one.'); } catch { setError('That photo could not be read. Type the number instead.'); } };
  const again = () => { setSt({ s: 'idle' }); setCode(''); setError(undefined); };
  const done = (day: string) => go('diary', { date: day }, true); // replaces this page, so Back does not return to a finished scan
  const create = (barcode: string) => ui.open((c) => <FoodEditor food={blankFood({ barcode, preferredUnit: 'serving' })} close={c} onSaved={(id) => void show(id)} />);

  const product = st.s === 'product' ? st.food : undefined;
  const scanLabel = () => ui.open((c) => <LabelScanner close={c} onUse={async (label) => {
    const { id, createdAt: _c, updatedAt: _u, ...rest } = await askMerge(ui, product!, label);
    try { await saveFood({ ...rest, nutritionSource: 'label', verified: true }, id); await show(id); ui.toast('Food updated'); } catch (e) { setError(errorText(e)); }
  }} />);
  const edit = () => ui.open((c) => <FoodEditor food={product!} close={c} onSaved={(id) => void show(id)} />);
  const add = () => ui.open((c) => <LogSheet item={{ ...foodLoggable(product!), source: 'scan' }} date={date} meal={meal} close={c} onDone={done} />);
  const bases = product ? BASES.filter((b) => product.nutrition[b]) : [];
  /** Same numbers, but per something else: online data and labels are sometimes filed under the wrong heading. */
  const changeBasis = async (to: Basis) => {
    const { id, createdAt: _c, updatedAt: _u, ...rest } = product!, from = bases[0];
    if (to === from) return;
    try { await saveFood({ ...rest, ...fitBasis(to, rest.measurementType), nutrition: { [to]: rest.nutrition[from] } }, id); await show(id, st.s === 'product' ? st.warnings : []); ui.toast(`Values are now ${BASIS_LABEL[to].toLowerCase()}`); } catch (e) { setError(errorText(e)); }
  };
  const refresh = async () => {
    if (!product) return;
    const r = await lookupProduct(product.barcode!);
    if (r.status !== 'found') return setError(r.status === 'error' ? r.message : 'Open Food Facts does not have this product.');
    if (!(await ui.confirm({ title: 'Replace with online data?', body: `${product.verified ? 'You have checked the saved values yourself. ' : ''}The name, serving size and nutrition saved on this device will be replaced by the Open Food Facts version. Past diary entries do not change.`, confirm: 'Replace my data', danger: product.verified }))) return;
    try { await saveFood({ ...r.draft, name: r.draft.name || product.name }, product.id); await show(product.id, r.warnings); } catch (e) { setError(errorText(e)); }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-3 flex items-center gap-1"><IconButton label="Back" onClick={() => goBack('diary')}><ArrowLeft size={22} /></IconButton><h1 className="text-xl font-semibold">Scan barcode</h1></header>
      <div className="space-y-4">
        {st.s === 'idle' && (
          <>
            <Camera onBarcode={(h) => void lookup(h.text, h.format)} />
            <form noValidate className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); void lookup(code); }}>
              <div className="flex items-end gap-3"><Field className="flex-1" label="Barcode number" inputMode="numeric" pattern="[0-9]*" value={code} onChange={setCode} placeholder="8, 12 or 13 digits" /><Button type="submit" variant="primary" disabled={!code.trim()}>Look up</Button></div>
              <label className="flex min-h-11 cursor-pointer items-center justify-center gap-2 text-[15px] font-medium text-leaf-dark focus-within:outline-2 focus-within:outline-leaf"><ImageUp size={18} />Read from a photo<input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void fromPhoto(f); }} /></label>
            </form>
            <p className="text-[13px] text-muted">Your own foods are searched first. If there is no match, only the barcode number is sent to Open Food Facts, and the product is saved to your foods.</p>
          </>
        )}
        {st.s === 'busy' && <div role="status" className="card p-8 text-center text-muted">Looking up {st.code}…</div>}
        {st.s === 'missing' && (
          <div className="card space-y-4 p-5">
            <div><h2 className="text-lg font-semibold">{st.message ? 'Lookup did not finish' : 'Product not found'}</h2><p className="mt-1 text-sm text-muted">{st.message ?? `Open Food Facts has no product with barcode ${st.code}. You can add it yourself.`}</p></div>
            <div className="grid gap-3 sm:grid-cols-2">
              {st.message && <Button variant="primary" onClick={() => void lookup(st.code)}><RefreshCw size={18} />Try again</Button>}
              <Button variant={st.message ? 'secondary' : 'primary'} onClick={() => create(st.code)}>Create food</Button>
              <Button onClick={() => ui.open((c) => <QuickAdd date={date} meal={meal} close={c} />)}>Quick Add without saving</Button>
              <Button onClick={again}>Scan another</Button>
            </div>
          </div>
        )}
        {product && (
          <>
            <article className="card space-y-4 p-4">
              <div className="flex gap-4"><Thumb food={product} big /><div className="min-w-0"><h2 className="text-lg font-semibold">{product.name}</h2><p className="text-sm text-muted">{product.brand}</p><p className="num text-sm text-muted">{product.barcode}</p><p className="mt-1 text-[13px] font-medium text-leaf-dark">Saved in your foods</p></div></div>
              {st.s === 'product' && st.warnings.map((w) => <Note key={w} tone="warn">{w}</Note>)}
              <div className="grid gap-3 sm:grid-cols-2">
                <Button variant="primary" onClick={add} className="sm:col-span-2">Add to Diary</Button>
                <Button onClick={edit}><Pencil size={16} />Edit Nutrition</Button>
                <Button onClick={scanLabel}><ScanText size={18} />Scan Nutrition Label</Button>
                <Button onClick={refresh}><RefreshCw size={16} />Get online version</Button>
                <Button onClick={again}>Scan another</Button>
              </div>
            </article>
            {bases.length === 1 && <div><p aria-hidden className="mb-1.5 text-sm font-medium">These values are</p><Segmented label="These values are" value={bases[0]} onChange={(b) => void changeBasis(b)} options={BASES.map((b) => ({ value: b, label: BASIS_LABEL[b] }))} /></div>}
            <ProfileTable food={product} />
            <div className="card p-4"><FoodFacts food={product} /></div>
          </>
        )}
        {error && <Note tone="error">{error}</Note>}
      </div>
    </div>
  );
}
