import { Camera as CameraIcon, ImageUp, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LOW_CONFIDENCE, parseLabel, valuesOf, type ParsedLabel } from '../lib/ocrParse';
import { prepareForOcr, recognise } from '../lib/scanner';
import { BASES, BASIS_LABEL, type Basis, type NutrientKey, type Profiles, type Serving } from '../lib/types';
import { Camera } from './Camera';
import { fromForm, ProfileFields, ServingFields, toForm, type Flags } from './NutritionFields';
import { Button, Check, Note, Sheet } from './ui';

export interface VerifiedLabel { profiles: Profiles; serving: Serving }
const flagsOf = (col?: ParsedLabel['unassigned']) => Object.fromEntries(Object.entries(col ?? {}).filter(([, v]) => v.uncertain).map(([k, v]) => [k, v.reason!])) as Partial<Record<NutrientKey, string>>;

export function LabelScanner({ close, onUse }: { close: () => void; onUse: (l: VerifiedLabel) => void | Promise<void> }) {
  const [photo, setPhoto] = useState<Blob>(), [turns, setTurns] = useState(0), [url, setUrl] = useState<string>(), [live, setLive] = useState(false);
  const [progress, setProgress] = useState<number>(), [error, setError] = useState<string>(), [result, setResult] = useState<ParsedLabel>(), [confidence, setConfidence] = useState<number>();
  const [form, setForm] = useState(() => toForm()), [basis, setBasis] = useState<Basis>('per100g'), [checked, setChecked] = useState(false), [version, setVersion] = useState(0);
  const run = useRef(0), touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  useEffect(() => { if (!photo) return setUrl(undefined); const u = URL.createObjectURL(photo); setUrl(u); return () => URL.revokeObjectURL(u); }, [photo]);
  useEffect(() => () => { run.current++; }, []);

  const read = async (b: Blob, t: number) => {
    const mine = ++run.current;
    setPhoto(b); setTurns(t); setLive(false); setError(undefined); setResult(undefined); setChecked(false); setProgress(0);
    try {
      const { lines, confidence: c } = await recognise(await prepareForOcr(b, t), (p) => mine === run.current && setProgress(p));
      if (mine !== run.current) return;
      const r = parseLabel(lines), cols = BASES.filter((x) => r.columns[x]);
      setConfidence(c); setResult(r);
      setForm(toForm(r.serving.unit === 'ml' || r.columns.per100ml ? 'liquid' : 'solid', r.serving, Object.fromEntries(cols.map((x) => [x, valuesOf(r.columns[x])]))));
      setBasis(cols[0] ?? 'per100g'); setVersion((v) => v + 1);
      if (!cols.length && !r.unassigned) setError('No nutrition values could be read. Try a closer, sharper photo in good light, rotate it, or type the values below.');
    } catch { if (mine === run.current) { setResult({ columns: {}, serving: {} }); setError(navigator.onLine ? 'The label reader could not process this image. Type the values below instead.' : 'The label reader is not stored on this device yet and you are offline. Type the values below instead.'); } }
    finally { if (mine === run.current) setProgress(undefined); }
  };
  const assign = (b: Basis) => { setForm({ ...form, profiles: { ...form.profiles, [b]: toForm('solid', {}, { [b]: valuesOf(result!.unassigned) }).profiles[b] } }); setResult({ ...result!, columns: { [b]: result!.unassigned }, unassigned: undefined }); setBasis(b); setVersion((v) => v + 1); };

  const flags: Flags = Object.fromEntries(BASES.map((b) => [b, flagsOf(result?.columns[b])]));
  const flagged = Object.values(flags).reduce((n, f) => n + Object.keys(f ?? {}).length, 0), out = fromForm(form);
  const use = async () => {
    if (out.error) return setError(out.error);
    if (!Object.keys(out.profiles).length) return setError('Enter at least one value.');
    if (!checked) return setError('Please confirm that you have compared the values with the label.');
    close(); await onUse({ profiles: out.profiles, serving: out.serving });
  };
  const pick = (label: string, Icon: typeof CameraIcon, capture: boolean, primary: boolean) => (
    <label className={`flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] px-4 text-[15px] font-medium focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-leaf ${primary ? 'bg-leaf text-white' : 'border border-[#cfd6d0] bg-white'}`}>
      <Icon size={18} />{label}
      <input type="file" accept="image/*" {...(capture && { capture: 'environment' as const })} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f, 0); }} />
    </label>
  );
  return (
    <Sheet title="Scan nutrition label" onClose={() => { run.current++; close(); }} onSubmit={result ? use : undefined} footer={result && <Button type="submit" variant="primary" className="flex-1">Use these values</Button>}>
      {!result && progress === undefined && (
        <>
          {live ? <Camera onPhoto={(b) => void read(b, 0)} /> : <p className="text-[15px] text-muted">Photograph the nutrition table straight on, filling the frame. The photo is read on this device and is not uploaded or kept.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {touch ? pick('Take photo', CameraIcon, true, true) : !live && <Button variant="primary" className="min-h-12" onClick={() => setLive(true)}><CameraIcon size={18} />Use camera</Button>}
            {pick('Choose a photo', ImageUp, false, false)}
          </div>
          <Button variant="ghost" className="w-full" onClick={() => setResult({ columns: {}, serving: {} })}>Type the values instead</Button>
        </>
      )}
      {url && <img src={url} alt="Your label" className="mx-auto max-h-64 rounded-[10px] border border-line object-contain" style={{ transform: `rotate(${turns * 90}deg)` }} />}
      {progress !== undefined && <div role="status" className="space-y-2 text-center text-sm text-muted"><p>{progress ? `Reading label… ${Math.round(progress * 100)}%` : 'Preparing label reader…'}</p><div className="h-1.5 overflow-hidden rounded-full bg-[#e5eae6]"><div className="h-full bg-leaf" style={{ width: `${progress * 100}%` }} /></div></div>}
      {result && (
        <>
          {photo && <div className="flex flex-wrap gap-2"><Button onClick={() => void read(photo, (turns + 1) % 4)}><RotateCw size={16} />Rotate and read again</Button><Button onClick={() => { setPhoto(undefined); setResult(undefined); setError(undefined); }}>New photo</Button></div>}
          {confidence !== undefined && photo && !error && <Note tone={confidence < LOW_CONFIDENCE || flagged ? 'warn' : 'info'}>Reading confidence: {Math.round(confidence)}%. {flagged ? `${flagged} highlighted ${flagged === 1 ? 'value needs' : 'values need'} a closer look.` : 'Compare every value with the label.'}</Note>}
          {result.unassigned && <Note tone="warn"><p className="mb-2 font-medium">The label’s basis could not be read. What are these values for?</p><div className="flex flex-wrap gap-2">{BASES.map((b) => <Button key={b} onClick={() => assign(b)}>{BASIS_LABEL[b]}</Button>)}</div></Note>}
          <ProfileFields key={version} expanded form={form} setForm={setForm} basis={basis} setBasis={setBasis} flags={flags} />
          <section className="space-y-3"><h3 className="font-semibold">Serving size on the label</h3><ServingFields form={form} setForm={setForm} /></section>
          <Check checked={checked} onChange={setChecked}>I have compared these values with the label</Check>
        </>
      )}
      {error && <Note tone="error">{error}</Note>}
    </Sheet>
  );
}
