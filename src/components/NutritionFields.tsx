import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { BASES, BASIS_LABEL, MEASUREMENTS, NUTRIENTS, NUTRIENT_KEYS, UNITS, type Basis, type MeasurementType, type NutrientKey, type Nutrients, type Profiles, type Serving, type Unit } from '../lib/types';
import { numStr, parseNum, unitLabel } from '../lib/format';
import { Button, cx, Field, NumField, Segmented, SelectField } from './ui';

/** Text-field state shared by every form that edits nutrition. '' means unknown. */
export type NutrientText = Partial<Record<NutrientKey, string>>;
export interface NutritionForm {
  measurementType: MeasurementType;
  serving: { size: string; unit: '' | 'g' | 'ml' | 'piece'; description: string; weightG: string; volumeMl: string; pieceName: string };
  profiles: Record<Basis, NutrientText>;
}
export const nutrientText = (n: Nutrients | undefined): NutrientText => Object.fromEntries(NUTRIENT_KEYS.filter((k) => n?.[k] !== undefined).map((k) => [k, numStr(n![k])]));
export function toForm(measurementType: MeasurementType = 'solid', s: Serving = {}, p: Profiles = {}): NutritionForm {
  return {
    measurementType,
    serving: { size: numStr(s.size), unit: s.unit ?? '', description: s.description ?? '', weightG: s.unit === 'g' ? '' : numStr(s.weightG), volumeMl: s.unit === 'ml' ? '' : numStr(s.volumeMl), pieceName: s.pieceName ?? '' },
    profiles: { perServing: nutrientText(p.perServing), per100g: nutrientText(p.per100g), per100ml: nutrientText(p.per100ml) },
  };
}
export function readNutrientText(t: NutrientText): { value: Nutrients; bad: NutrientKey[] } {
  const value: Nutrients = {}, bad: NutrientKey[] = [];
  for (const k of NUTRIENT_KEYS) { const n = parseNum(t[k] ?? ''); if (Number.isNaN(n)) bad.push(k); else if (n !== undefined) value[k] = n; }
  return { value, bad };
}
export function fromForm(f: NutritionForm): { serving: Serving; profiles: Profiles; error?: string } {
  let error: string | undefined;
  const n = (raw: string, what: string) => { const v = parseNum(raw); if (Number.isNaN(v) || v === 0) { error ??= `${what} must be a number above zero.`; return undefined; } return v; };
  const s = f.serving, size = n(s.size, 'Serving size'), unit = s.unit || undefined, serving: Serving = {};
  if (size && unit) Object.assign(serving, { size, unit });
  const weightG = unit === 'g' ? size : n(s.weightG, 'Serving weight'), volumeMl = unit === 'ml' ? size : n(s.volumeMl, 'Serving volume');
  if (weightG) serving.weightG = weightG;
  if (volumeMl) serving.volumeMl = volumeMl;
  if (s.description.trim()) serving.description = s.description.trim();
  if (s.pieceName.trim()) serving.pieceName = s.pieceName.trim();
  const profiles: Profiles = {};
  for (const b of BASES) {
    const { value, bad } = readNutrientText(f.profiles[b]);
    if (bad.length) error ??= `${BASIS_LABEL[b]}: ${NUTRIENTS[bad[0]].label} is not a valid number.`;
    if (Object.keys(value).length) profiles[b] = value;
  }
  return { serving, profiles, error };
}

const MAIN: NutrientKey[] = ['calories', 'protein', 'carbs', 'fat'];
export type Flags = Partial<Record<Basis, Partial<Record<NutrientKey, string>>>>;
/** Nesting as printed on packs: sugars belong to carbohydrates, saturated and trans fat to total fat. */
const INDENT: Partial<Record<NutrientKey, string>> = { sugar: 'pl-5', addedSugar: 'pl-10', saturatedFat: 'pl-5', transFat: 'pl-5' };

/** Laid out like the nutrition table on a pack: one nutrient per row, parts indented under their total. */
export function NutrientInputs({ value, onChange, flags, expanded = false }: { value: NutrientText; onChange: (v: NutrientText) => void; flags?: Partial<Record<NutrientKey, string>>; expanded?: boolean }) {
  const [more, setMore] = useState(expanded || NUTRIENT_KEYS.some((k) => !MAIN.includes(k) && value[k])), id = useId();
  return (
    <div className="card overflow-hidden">
      <ul className="divide-y divide-line">
        {NUTRIENT_KEYS.filter((k) => more || MAIN.includes(k)).map((k) => {
          const n = NUTRIENTS[k], bad = Number.isNaN(parseNum(value[k] ?? '')), note = bad ? 'Enter a number' : flags?.[k] && `Check: ${flags[k]}`;
          return (
            <li key={k} className={cx('px-4 py-2', flags?.[k] && 'bg-warn-soft')}>
              <div className="flex items-center gap-3">
                <label htmlFor={id + k} className={cx('min-w-0 flex-1 text-[15px]', INDENT[k] ?? 'font-semibold', INDENT[k] && 'text-muted')}>{n.label}</label>
                <div className="relative w-32 shrink-0 sm:w-40">
                  <input id={id + k} inputMode="decimal" autoComplete="off" placeholder="–" value={value[k] ?? ''} onChange={(e) => onChange({ ...value, [k]: e.target.value })} aria-invalid={bad} aria-describedby={note ? id + k + 'h' : undefined} className="control num pr-12 text-right" />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">{n.unit}</span>
                </div>
              </div>
              {note && <p id={id + k + 'h'} className={cx('mt-1 text-[13px]', INDENT[k], bad ? 'text-danger' : 'text-warn')}>{note}</p>}
            </li>
          );
        })}
      </ul>
      {!more && <button type="button" onClick={() => setMore(true)} className="flex min-h-12 w-full items-center justify-center gap-1 border-t border-line text-sm font-medium text-leaf-dark hover:bg-leaf-soft">Sugar, fibre, sodium and more <ChevronDown size={16} /></button>}
    </div>
  );
}

/** What a food's type and entry unit become when its values turn out to be per something else. */
export const fitBasis = (to: Basis, type: MeasurementType): { measurementType: MeasurementType; preferredUnit: Unit } => ({
  measurementType: to === 'per100ml' && type === 'solid' ? 'liquid' : to === 'per100g' && type === 'liquid' ? 'solid' : type,
  preferredUnit: to === 'per100ml' ? 'ml' : to === 'per100g' ? 'g' : 'serving',
});
export function ProfileFields({ form, setForm, basis, setBasis, flags, expanded, onMove }: { form: NutritionForm; setForm: (f: NutritionForm) => void; basis: Basis; setBasis: (b: Basis) => void; flags?: Flags; expanded?: boolean; onMove?: (to: Basis) => void }) {
  const [origin, setOrigin] = useState<Record<Basis, Basis>>({ perServing: 'perServing', per100g: 'per100g', per100ml: 'per100ml' }); // warnings from a label follow their values
  const filled = (b: Basis) => Object.values(form.profiles[b]).some((v) => v);
  /** Keeps the numbers and changes what they are per. Values already under the other tab change places, so nothing is lost. */
  const move = (to: Basis) => {
    setForm({ ...form, measurementType: fitBasis(to, form.measurementType).measurementType, profiles: { ...form.profiles, [to]: form.profiles[basis], [basis]: form.profiles[to] } });
    setOrigin({ ...origin, [to]: origin[basis], [basis]: origin[to] }); setBasis(to); onMove?.(to);
  };
  return (
    <section className="space-y-3" aria-label="Nutrition">
      <Segmented label="Nutrition basis" value={basis} onChange={setBasis} options={BASES.map((b) => ({ value: b, label: BASIS_LABEL[b], dot: filled(b) }))} />
      {filled(basis) && <div className="flex flex-wrap items-center gap-2 text-sm text-muted"><span>Wrong tab? Move these values to</span>{BASES.filter((b) => b !== basis).map((b) => <Button key={b} aria-label={`Move values to ${BASIS_LABEL[b]}`} className="px-3 text-sm" onClick={() => move(b)}>{BASIS_LABEL[b]}</Button>)}</div>}
      <NutrientInputs key={basis} expanded={expanded} value={form.profiles[basis]} flags={flags?.[origin[basis]]} onChange={(v) => setForm({ ...form, profiles: { ...form.profiles, [basis]: v } })} />
      <p className="text-[13px] text-muted">Leave a value empty if you don’t know it. Each basis is stored separately.</p>
    </section>
  );
}

export function ServingFields({ form, setForm }: { form: NutritionForm; setForm: (f: NutritionForm) => void }) {
  const s = form.serving, set = (p: Partial<NutritionForm['serving']>) => setForm({ ...form, serving: { ...s, ...p } });
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumField label="1 serving is" value={s.size} onChange={(size) => set({ size, unit: s.unit || (form.measurementType === 'liquid' ? 'ml' : form.measurementType === 'solid' ? 'g' : 'piece') })} placeholder="e.g. 30" />
      <SelectField label="Serving unit" value={s.unit} onChange={(unit) => set({ unit })} options={[['', 'Choose…'], ['g', 'grams (g)'], ['ml', 'millilitres (ml)'], ['piece', s.pieceName ? unitLabel('piece', { pieceName: s.pieceName }) : 'pieces']]} />
      {(s.unit === 'piece' || form.measurementType === 'countable' || form.measurementType === 'custom') && <Field className="col-span-2" label="One piece is called" value={s.pieceName} onChange={(pieceName) => set({ pieceName })} placeholder="slice, egg, roti, katori…" autoCapitalize="none" />}
      {s.unit !== 'g' && <NumField label="Serving weight" unit="g" value={s.weightG} onChange={(weightG) => set({ weightG })} placeholder="if known" />}
      {s.unit !== 'ml' && <NumField label="Serving volume" unit="ml" value={s.volumeMl} onChange={(volumeMl) => set({ volumeMl })} placeholder="if known" />}
      <Field className="col-span-2" label="Serving description" value={s.description} onChange={(description) => set({ description })} placeholder="e.g. 1 katori" />
    </div>
  );
}
export const MEASURE_LABEL: Record<MeasurementType, string> = { solid: 'Solid', liquid: 'Liquid', countable: 'Countable', custom: 'Custom' };
export const DEFAULT_UNIT: Record<MeasurementType, Unit> = { solid: 'g', liquid: 'ml', countable: 'piece', custom: 'piece' };
export function MeasurementField({ form, setForm, onPick }: { form: NutritionForm; setForm: (f: NutritionForm) => void; onPick?: (u: Unit) => void }) {
  return <SelectField label="Food type" value={form.measurementType} options={MEASUREMENTS.map((m) => [m, MEASURE_LABEL[m]])} onChange={(measurementType) => { setForm({ ...form, measurementType }); onPick?.(DEFAULT_UNIT[measurementType]); }} />;
}
export const unitOptions = (s: Serving | { pieceName: string }): [Unit, string][] => UNITS.map((u) => [u, u === 'g' ? 'grams (g)' : u === 'ml' ? 'millilitres (ml)' : unitLabel(u, s as Serving)]);

export function Fold({ title, hint, open, children }: { title: string; hint?: string; open?: boolean; children: ReactNode }) {
  const [isOpen, setOpen] = useState(open);
  return (
    <details open={isOpen || undefined} onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }} className="card group">
      <summary className="flex min-h-12 items-center gap-2 px-4 text-[15px] font-medium">{title}{hint && <span className="min-w-0 truncate text-sm font-normal text-muted">{hint}</span>}<ChevronDown size={18} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" /></summary>
      <div className="border-t border-line p-4">{children}</div>
    </details>
  );
}
