import { useEffect, useState } from 'react';
import { createBackup, recordExport, type BackupFile } from '../db/backup';
import { getDb, useStorage } from '../db/storage';
import { getSettings } from '../db/repo';
import { go } from '../lib/route';
import { Button, Note, useLive, useUI } from './ui';

function download(json: string, filename: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = filename;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const saveFile = download;
/** Share sheet on phones (Files, AirDrop, Mail…), download elsewhere. Resolves false when the user backs out. */
export async function exportBackup(scope: BackupFile['scope'], how: 'auto' | 'download' = 'auto'): Promise<boolean> {
  const b = await createBackup(scope), file = new File([b.json], b.filename, { type: 'application/json' });
  if (how === 'auto' && matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if ((e as DOMException).name === 'AbortError') return false; download(b.json, b.filename); }
  } else download(b.json, b.filename);
  await recordExport(b);
  return true;
}
export function useExport() {
  const { toast } = useUI();
  return async (scope: BackupFile['scope'] = 'full', how?: 'auto' | 'download') => { try { if (await exportBackup(scope, how)) toast('Backup exported'); } catch (e) { toast(`Export failed: ${e instanceof Error ? e.message : e}`); } };
}

export function SessionBanner() {
  const { mode, db } = useStorage(), run = useExport(), used = useLive(async () => (await Promise.all([getDb().food_diary, getDb().foods, getDb().recipes].map((t) => t.count()))).some((n) => n > 0), []);
  useEffect(() => {
    if (mode !== 'session' || !used) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h);
  }, [mode, used, db]);
  if (mode !== 'session') return null;
  return <div className="mx-auto mb-4 max-w-6xl" role="alert"><Note tone="warn" action={<span className="flex gap-2"><Button onClick={() => go('backup')}>Restore a backup</Button><Button onClick={() => void run()}>Export now</Button></span>}><strong>Session-only mode:</strong> your changes may be lost when you close or refresh this page.</Note></div>;
}

export function BackupReminder() {
  const { mode } = useStorage(), run = useExport(), [hidden, setHidden] = useState(() => { try { return !!sessionStorage.getItem('reminder-hidden'); } catch { return false; } });
  const due = useLive(async () => {
    const s = await getSettings();
    if (!s.backupReminderDays) return undefined;
    const since = s.lastFullExportAt ?? (await getDb().food_diary.orderBy('createdAt').first())?.createdAt;
    if (!since) return undefined;
    const days = Math.floor((Date.now() - Date.parse(since)) / 86400000);
    return days >= s.backupReminderDays ? { days, ever: !!s.lastFullExportAt } : undefined;
  }, []);
  if (!due || hidden || mode === 'session') return null;
  return <div className="mt-4"><Note tone="warn" action={<span className="flex gap-2"><Button onClick={() => { setHidden(true); try { sessionStorage.setItem('reminder-hidden', '1'); } catch { /* fine */ } }}>Later</Button><Button onClick={() => void run()}>Back up</Button></span>}>{due.ever ? `Your last backup was ${due.days} days ago.` : 'You have not made a backup yet.'} Your diary exists only on this device.</Note></div>;
}

const onIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** Safari offers no install prompt, and it may delete a site's data after a week without a visit, so this is worth saying once. */
export function InstallHint() {
  const [hidden, setHidden] = useState(() => { try { return !!localStorage.getItem('install-hint-hidden'); } catch { return false; } });
  const used = useLive(async () => (await getDb().food_diary.count()) > 0, []);
  if (hidden || !onIPhone() || installed()) return null;
  return <div className="mt-4"><Note action={<Button onClick={() => { setHidden(true); try { localStorage.setItem('install-hint-hidden', '1'); } catch { /* fine */ } }}>Got it</Button>}><strong>Install the app to keep your diary safe.</strong> Tap Share, then Add to Home Screen. Safari may delete a website’s data after about a week without a visit.{used && ' The installed app starts empty, so export a backup here first and import it there.'}</Note></div>;
}
