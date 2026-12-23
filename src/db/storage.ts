/**
 * Decides where data lives. IndexedDB is always tried first. If it cannot be opened or written, the same
 * Dexie database runs on an in-memory IndexedDB, so every feature keeps working for the session.
 */
import { useSyncExternalStore } from 'react';
import { DiaryDB } from './db';

export type StorageMode = 'persistent' | 'session';
interface State { mode: StorageMode; db: DiaryDB; reason?: string }
let state: State | undefined;
const listeners = new Set<() => void>();
const set = (s: State) => { state = s; listeners.forEach((l) => l()); };

export function getDb(): DiaryDB { if (!state) throw new Error('Storage is not ready'); return state.db; }
export const getStorage = () => state!;
export const useStorage = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state!);
/** Test seam. */
export const useDatabaseForTests = (db: DiaryDB) => set({ mode: 'persistent', db });

const withTimeout = <T,>(p: Promise<T>, ms: number) => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('The database did not respond')), ms); })]).finally(() => clearTimeout(t));
};

async function openPersistent(): Promise<DiaryDB> {
  if (typeof indexedDB === 'undefined' || !indexedDB) throw new Error('IndexedDB is not available in this browser');
  const db = new DiaryDB();
  try {
    await withTimeout((async () => {
      await db.open();
      // Some private modes open the database but refuse writes, so prove a write works.
      await db.transaction('rw', db.data_backup_history, async () => {
        await db.data_backup_history.put({ id: '__probe__', type: 'import', at: '', counts: {} });
        await db.data_backup_history.delete('__probe__');
      });
    })(), 10000);
    return db;
  } catch (e) { db.close(); throw e; }
}

async function openMemory(): Promise<DiaryDB> {
  const { IDBFactory, IDBKeyRange } = await import('fake-indexeddb');
  const db = new DiaryDB('session-only-diary', { indexedDB: new IDBFactory() as unknown as IDBFactory, IDBKeyRange: IDBKeyRange as unknown as typeof globalThis.IDBKeyRange });
  await db.open();
  return db;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function initStorage() {
  // ?storage=session forces the fallback, so it can be tried without breaking a real database.
  if (new URLSearchParams(location.search).get('storage') === 'session') return set({ mode: 'session', db: await openMemory(), reason: 'Session-only mode was requested in the address bar' });
  try { set({ mode: 'persistent', db: await openPersistent() }); }
  catch (e) { console.warn('IndexedDB unavailable, using session storage', e); set({ mode: 'session', db: await openMemory(), reason: msg(e) }); }
}

const STORAGE_ERRORS = new Set(['QuotaExceededError', 'UnknownError', 'InvalidStateError', 'DatabaseClosedError', 'OpenFailedError', 'MissingAPIError', 'NotFoundError', 'TransactionInactiveError', 'AbortError']);
const isStorageError = (e: unknown): boolean => {
  const x = e as { name?: string; inner?: unknown } | undefined;
  return !!x && (STORAGE_ERRORS.has(x.name ?? '') || (!!x.inner && isStorageError(x.inner)));
};

/** Copy whatever is still readable, then continue in memory. */
async function fallBack(reason: unknown) {
  const from = state!.db, mem = await openMemory();
  for (const t of from.tables) { try { await mem.table(t.name).bulkPut(await withTimeout(Promise.resolve(t.toArray()), 5000)); } catch { /* unreadable: the on-disk copy is left untouched */ } }
  set({ mode: 'session', db: mem, reason: msg(reason) });
}

let askedToPersist = false;
/** Every write goes through here. Each `fn` must be a single transaction, which makes retrying safe. */
export async function write<T>(fn: (db: DiaryDB) => Promise<T>): Promise<T> {
  const { db, mode } = state!;
  try {
    const r = await fn(db);
    if (mode === 'persistent' && !askedToPersist) { askedToPersist = true; void requestPersistence(); }
    return r;
  } catch (e) {
    if (mode !== 'persistent' || !isStorageError(e)) throw e;
    // iOS sometimes drops the database connection while the app is in the background: reopen before giving up.
    try { db.close(); await withTimeout(Promise.resolve(db.open()), 5000); return await fn(db); }
    catch (e2) { if (!isStorageError(e2) && msg(e2) !== 'The database did not respond') throw e2; await fallBack(e2); return fn(getDb()); }
  }
}

export async function requestPersistence(): Promise<boolean> {
  try { return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { return false; }
}
export async function storageInfo() {
  try {
    const [persisted, est] = await Promise.all([navigator.storage?.persisted?.(), navigator.storage?.estimate?.()]);
    return { persisted: persisted ?? false, usage: est?.usage, quota: est?.quota };
  } catch { return { persisted: false, usage: undefined, quota: undefined }; }
}
