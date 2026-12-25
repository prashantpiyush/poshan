import { ChevronRight, Database, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { countBetween, deleteBetween, diaryBounds, getSettings, updateSettings } from '../db/repo';
import { getStorage, requestPersistence, storageInfo, useStorage } from '../db/storage';
import { fmtDate, oldestDaysRange } from '../lib/date';
import { numStr, parseNum } from '../lib/format';
import { go } from '../lib/route';
import { ocrStoredOffline, prepareOcrOffline } from '../lib/scanner';
import { NUTRIENTS, NUTRIENT_KEYS, type Settings as S } from '../lib/types';
import { useExport } from '../components/Status';
import { NutrientInputs, nutrientText, readNutrientText } from '../components/NutritionFields';
import { Button, errorText, Note, NumField, PageHead, SelectField, useLive, useUI } from '../components/ui';

export function Settings() {
  const s = useLive(getSettings, []);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHead title="Settings" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {s && <Goals key={s.updatedAt} s={s} />}
        <div className="space-y-4"><Storage s={s} /><DeleteOldest /><OfflineLabel /><Privacy /></div>
      </div>
    </div>
  );
}
function Goals({ s }: { s: S }) {
  const { toast } = useUI(), [v, setV] = useState(() => nutrientText(s.goals)), [upkeep, setUpkeep] = useState(numStr(s.maintenanceCalories)), [error, setError] = useState<string>();
  const save = async () => { const { value, bad } = readNutrientText(v); if (bad.length) return setError(`${NUTRIENTS[bad[0]].label} is not a valid number.`); for (const k of NUTRIENT_KEYS) if (value[k] === 0 && !NUTRIENTS[k].limit) return setError(`${NUTRIENTS[k].label} must be above zero, or empty for no goal.`); const maintenanceCalories = parseNum(upkeep); if (maintenanceCalories !== undefined && !(maintenanceCalories > 0)) return setError('Maintenance calories must be a number above zero, or empty.'); try { await updateSettings({ goals: value, maintenanceCalories }); toast('Goals saved'); } catch (e) { setError(errorText(e)); } };
  return (
    <form className="card space-y-4 p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div><h2 className="text-lg font-semibold">Daily goals</h2><p className="text-sm text-muted">The starting values are general adult figures, not medical advice. Sugar, saturated and trans fat and sodium are upper limits. Leave a goal empty to hide its progress bar.</p></div>
      <NutrientInputs expanded value={v} onChange={(x) => { setV(x); setError(undefined); }} />
      <div className="border-t border-line pt-4"><NumField label="Maintenance calories (optional)" value={upkeep} onChange={(x) => { setUpkeep(x); setError(undefined); }} placeholder="e.g. 2300" /><p className="mt-1.5 text-sm text-muted">What you would eat in a day to keep your weight steady. An online TDEE calculator gives an estimate. Trends uses it to show your real deficit next to your plan.</p></div>
      {error && <Note tone="error">{error}</Note>}
      <Button type="submit" variant="primary" className="w-full">Save goals</Button>
    </form>
  );
}
const size = (n?: number) => (n === undefined ? 'unknown' : n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);
function Storage({ s }: { s?: S }) {
  const { mode, reason } = useStorage(), { toast } = useUI(), run = useExport(), [info, setInfo] = useState<Awaited<ReturnType<typeof storageInfo>>>();
  useEffect(() => { void storageInfo().then(setInfo); }, []);
  const protect = async () => { const ok = await requestPersistence(); setInfo(await storageInfo()); toast(ok ? 'Storage is now protected' : 'The browser declined for now. Installing the app to your Home Screen usually helps.'); };
  return (
    <section className="card p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Database size={20} className="text-leaf" />Storage and backup</h2>
      <p className="mt-2 text-sm" data-testid="storage-status">{mode === 'session' ? <><strong>Session only.</strong> Data is held in memory and will be lost when this page closes. Reason: {reason}.</> : <><strong>Saved on this device</strong>{info && ` (${size(info.usage)} used, including the offline app).`} {info && (info.persisted ? 'Protected from automatic clean-up.' : 'The browser may clear it if the device runs very low on space or the app is unused for a long time.')}</>}</p>
      {mode === 'persistent' && info && !info.persisted && <Button className="mt-3" onClick={protect}>Ask the browser to protect my data</Button>}
      <p className="mt-3 text-sm text-muted">Last full backup: {s?.lastFullExportAt ? new Date(s.lastFullExportAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'never'}</p>
      <div className="mt-3 grid grid-cols-2 gap-3"><Button variant="primary" onClick={() => void run()}>Export backup</Button><Button onClick={() => go('backup')}>Backup &amp; Restore<ChevronRight size={16} /></Button></div>
      <SelectField className="mt-4" label="Remind me to back up" value={String(s?.backupReminderDays ?? 7)} onChange={(v) => void updateSettings({ backupReminderDays: Number(v) }).catch((e) => toast(errorText(e)))} options={[['3', 'Every 3 days'], ['7', 'Every week'], ['14', 'Every 2 weeks'], ['30', 'Every month'], ['0', 'Never']]} />
    </section>
  );
}
function DeleteOldest() {
  const ui = useUI(), run = useExport(), [raw, setRaw] = useState(''), bounds = useLive(diaryBounds, []);
  const n = /^\d{1,5}$/.test(raw.trim()) ? Number(raw) : 0, r = bounds && n > 0 ? oldestDaysRange(bounds.first, bounds.last, n) : undefined;
  const count = useLive(async () => (r ? countBetween(r.start, r.end) : 0), [r?.start, r?.end]);
  const label = r && `${fmtDate(r.start)} – ${fmtDate(r.end)}`;
  const go = async () => {
    if (!r) return;
    const c = await countBetween(r.start, r.end);
    if (!(await ui.confirm({ title: `Delete ${c} diary ${c === 1 ? 'entry' : 'entries'}?`, body: <><strong className="text-ink">{label}</strong><br />This cannot be undone. Foods, recipes and settings are kept. {getStorage().mode === 'persistent' && 'Export a backup first if you might need these days again.'}</>, confirm: 'Delete entries', danger: true }))) return;
    try { const gone = await deleteBetween(r.start, r.end); setRaw(''); ui.toast(`Deleted ${gone} diary ${gone === 1 ? 'entry' : 'entries'}`); } catch (e) { ui.toast(errorText(e)); }
  };
  return (
    <section className="card space-y-3 p-4">
      <div><h2 className="text-lg font-semibold">Delete oldest diary days</h2><p className="text-sm text-muted">{bounds ? `Counts calendar days from your first entry on ${fmtDate(bounds.first)}.` : 'Your diary is empty.'}</p></div>
      <NumField label="Number of oldest days" inputMode="numeric" value={raw} onChange={setRaw} disabled={!bounds} placeholder="e.g. 30" error={raw.trim() && !n ? 'Enter a whole number above zero' : undefined} />
      {r && <Note tone="warn"><strong data-testid="delete-range">{label}</strong><br />{count ?? '…'} diary {count === 1 ? 'entry' : 'entries'} will be deleted. We recommend exporting a backup first.</Note>}
      <div className="grid grid-cols-2 gap-3"><Button onClick={() => void run()} disabled={!r}>Export first</Button><Button variant="danger" disabled={!r || !count} onClick={go}>Delete…</Button></div>
    </section>
  );
}
function OfflineLabel() {
  const { toast } = useUI(), [busy, setBusy] = useState(false), [stored, setStored] = useState(false);
  useEffect(() => { void ocrStoredOffline().then(setStored); }, []);
  const run = async () => { setBusy(true); try { await prepareOcrOffline(); toast(navigator.serviceWorker?.controller ? 'Label scanner is ready for offline use' : 'Label scanner works. Reload once so it can be kept for offline use.'); setStored(await ocrStoredOffline()); } catch { toast('The label scanner could not be downloaded. Check your connection.'); } setBusy(false); };
  return <section className="card p-4"><h2 className="text-lg font-semibold">Label scanner offline</h2><p className="mt-1 text-sm text-muted">{stored ? <><strong className="text-leaf-dark">Stored on this device.</strong> You can scan nutrition labels without internet.</> : 'The label reader (about 20 MB) is stored the first time you use it, or now. If you add this app to your Home Screen, do this inside the installed app, because iPhone keeps its storage separate from Safari.'}</p><Button className="mt-3" disabled={busy} onClick={run}>{busy ? 'Checking…' : stored ? 'Test label reader' : 'Download label reader'}</Button></section>;
}
function Privacy() {
  return <section className="card p-4 text-sm text-muted"><h2 className="mb-1 flex items-center gap-2 text-lg font-semibold text-ink"><ShieldCheck size={20} className="text-leaf" />Privacy</h2>No account, no cloud and no analytics. Your diary stays in this browser. When a scanned barcode is not in your foods, that number is sent to Open Food Facts, and product pictures are loaded from there. Label photos are read on this device. Product data: Open Food Facts contributors (ODbL). Built-in dishes, fruits and nuts: USDA FoodData Central; dishes are estimates for a typical portion.</section>;
}
