import { ArrowLeft, FileUp } from 'lucide-react';
import { useState } from 'react';
import { mergeBackup, parseBackup, previewImport, restoreBackup, type BackupFile, type ConflictRule, type Counts, type ImportPreview, type ImportSummary } from '../db/backup';
import { getDb } from '../db/storage';
import { fmtDate, toISO } from '../lib/date';
import { goBack } from '../lib/route';
import { saveFile, useExport } from '../components/Status';
import { Button, Check, cx, errorText, IconButton, Note, Segmented, SelectField, useLive, useUI } from '../components/ui';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const list = (c: Partial<Counts>) => ([['foods', 'foods'], ['diaryEntries', 'diary entries'], ['recipes', 'recipes']] as const).filter(([k]) => c[k] !== undefined).map(([k, l]) => `${c[k]} ${l}`).join(', ');
interface Loaded { file: string; data: BackupFile; preview: ImportPreview; problems: string[]; duplicates: number; invalid: number }

export function Backup() {
  const ui = useUI(), run = useExport();
  const [f, setF] = useState<Loaded>(), [error, setError] = useState<string>(), [mode, setMode] = useState<'merge' | 'restore'>('merge'), [rule, setRule] = useState<ConflictRule>('keep'), [goals, setGoals] = useState(false), [busy, setBusy] = useState(false), [done, setDone] = useState<ImportSummary>();
  const history = useLive(() => getDb().data_backup_history.orderBy('at').reverse().limit(12).toArray(), []);
  const load = async (name: string, text: string) => {
    setError(undefined); setDone(undefined); setF(undefined);
    const r = parseBackup(text);
    if (!r.ok) return setError(r.error);
    setF({ file: name, data: r.data, problems: r.problems, duplicates: r.duplicates, invalid: r.invalid, preview: await previewImport(r.data) }); setMode('merge'); setRule('keep');
  };
  const apply = async () => {
    if (!f) return;
    if (mode === 'restore' && !(await ui.confirm({ title: f.data.scope === 'full' ? 'Replace everything on this device?' : 'Replace your food database?', body: `${f.data.scope === 'full' ? 'Your current diary, foods, recipes and goals' : 'Your current foods'} will be replaced by the backup from ${when(f.data.exportedAt)}. A safety copy of your current data is kept in the history below.`, confirm: 'Replace', danger: true }))) return;
    setBusy(true); setError(undefined);
    try { setDone(mode === 'restore' ? await restoreBackup(f.data) : await mergeBackup(f.data, rule, goals)); setF(undefined); } catch (e) { setError(`Nothing was changed. ${errorText(e)}`); }
    setBusy(false);
  };
  const p = f?.preview, conflicts = p ? p.foods.conflict + p.diaryEntries.conflict + p.recipes.conflict : 0;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="flex items-center gap-1"><IconButton label="Back" onClick={() => goBack('settings')}><ArrowLeft size={22} /></IconButton><h1 className="text-2xl font-semibold">Backup &amp; Restore</h1></header>
      <section className="card space-y-3 p-4">
        <div><h2 className="text-lg font-semibold">Export</h2><p className="text-sm text-muted">The file is not encrypted, so keep it somewhere private.</p></div>
        <div className="grid gap-3 sm:grid-cols-2"><Button variant="primary" onClick={() => void run('full')}>Export everything</Button><Button onClick={() => void run('foods')}>Export foods only</Button></div>
        {matchMedia('(pointer: coarse)').matches && <Button variant="ghost" className="w-full" onClick={() => void run('full', 'download')}>Download instead of sharing</Button>}
      </section>
      <section className="card space-y-4 p-4">
        <div><h2 className="text-lg font-semibold">Import</h2><p className="text-sm text-muted">You will see what is in the file before anything changes.</p></div>
        <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-leaf bg-leaf-soft px-4 font-medium text-leaf-dark focus-within:outline-2 focus-within:outline-leaf"><FileUp size={18} />Choose a backup file
          <input type="file" accept=".json,application/json" className="sr-only" onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x && x.size > 100_000_000) setError('This file is too large to be a food diary backup.'); else if (x) try { await load(x.name, await x.text()); } catch (err) { setError(errorText(err)); } }} /></label>
        {f && p && (
          <div className="space-y-4" data-testid="import-preview">
            <div className="text-sm"><p className="font-medium break-all">{f.file}</p><p className="text-muted">{f.data.scope === 'full' ? 'Full backup' : 'Foods only'} · format {f.data.backupVersion} · {when(f.data.exportedAt)}{p.dateRange && ` · diary ${fmtDate(p.dateRange.from)} – ${fmtDate(p.dateRange.to)}`}</p></div>
            <table className="num w-full text-sm"><thead><tr className="border-b border-line text-right text-muted"><th className="py-2 text-left font-normal">In this file</th><th className="font-normal">New</th><th className="font-normal">Identical</th><th className="font-normal">Different</th></tr></thead>
              <tbody>{([['Foods', p.foods], ['Diary entries', p.diaryEntries], ['Recipes', p.recipes]] as const).map(([l, t]) => <tr key={l} className="border-b border-line text-right"><th scope="row" className="py-2 text-left font-normal">{l}</th><td>{t.added}</td><td>{t.same}</td><td className={cx(t.conflict > 0 && 'font-semibold text-warn')}>{t.conflict}</td></tr>)}</tbody></table>
            {(f.duplicates > 0 || f.invalid > 0) && <Note tone="warn">{f.duplicates} duplicate and {f.invalid} unusable records will be skipped.<ul className="mt-1 list-disc pl-5">{f.problems.map((x, i) => <li key={i}>{x}</li>)}</ul></Note>}
            <Segmented label="Import method" value={mode} onChange={setMode} options={[{ value: 'merge', label: 'Merge' }, { value: 'restore', label: 'Full restore' }]} />
            {mode === 'merge' ? <div className="space-y-2"><p className="text-sm text-muted">Adds what is missing and deletes nothing.</p>
              {conflicts > 0 && <SelectField label={`${conflicts} record${conflicts === 1 ? '' : 's'} exist here with different content`} value={rule} onChange={setRule} options={[['keep', 'Keep the version on this device'], ['newer', 'Keep whichever was edited last'], ['replace', 'Use the version from the backup']]} />}
              {f.data.scope === 'full' && <Check checked={goals} onChange={setGoals}>Also use the goals and settings from this backup</Check>}</div>
              : <Note tone="warn">Replaces {f.data.scope === 'full' ? 'all current data' : 'your current foods; the diary and recipes stay'}. A safety copy is made first.</Note>}
            <div className="flex gap-3"><Button onClick={() => setF(undefined)}>Cancel</Button><Button variant="primary" className="flex-1" disabled={busy} onClick={apply}>{busy ? 'Importing…' : mode === 'merge' ? 'Merge backup' : 'Restore backup'}</Button></div>
          </div>
        )}
        {done && <div data-testid="import-summary"><Note><strong>{done.mode === 'merge' ? 'Merge' : 'Restore'} complete.</strong> {done.mode === 'merge' ? 'Added' : 'Restored'} {list(done.added)}.{done.updated > 0 && ` Updated ${done.updated}.`}{done.kept > 0 && ` Kept your version of ${done.kept}.`}{done.mode === 'restore' && ` Replaced ${done.removed} earlier records; a safety copy is in the history below.`}</Note></div>}
        {error && <Note tone="error">{error}</Note>}
      </section>
      {!!history?.length && <section className="card p-4"><h2 className="text-lg font-semibold">History</h2><ul className="mt-2 divide-y divide-line text-sm">{history.map((h) => (
        <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"><span className="min-w-0 flex-1 basis-56"><span className="block font-medium">{{ 'export-full': 'Full export', 'export-foods': 'Foods export', 'pre-restore': 'Safety copy before restore', import: 'Import' }[h.type]}</span><span className="text-muted">{when(h.at)} · {list(h.counts)}</span></span>
          {h.payload && <span className="flex gap-2"><Button onClick={() => saveFile(h.payload!, h.filename ?? `safety-${toISO(new Date())}.json`)}>Download</Button><Button onClick={() => void load('Safety copy', h.payload!)}>Open</Button></span>}</li>))}</ul></section>}
    </div>
  );
}
