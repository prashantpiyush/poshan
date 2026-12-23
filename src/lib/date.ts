/** Calendar days are plain YYYY-MM-DD strings in the user's local time, so time zones and DST can never shift a diary day. */
const p2 = (n: number) => String(n).padStart(2, '0');
export const toISO = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const today = () => toISO(new Date());
const utc = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const isISODate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s).getTime()) && utc(s).toISOString().slice(0, 10) === s;
export function addDays(iso: string, n: number) { const d = utc(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86400000);
export const weekStart = (iso: string) => addDays(iso, -((utc(iso).getUTCDay() + 6) % 7)); // Monday
export const range = (start: string, n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));
export const fmtDate = (iso: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Intl.DateTimeFormat('en-IN', { ...o, timeZone: 'UTC' }).format(utc(iso));
export function relativeDay(iso: string) {
  const d = daysBetween(today(), iso);
  return d === 0 ? 'Today' : d === -1 ? 'Yesterday' : d === 1 ? 'Tomorrow' : fmtDate(iso, { weekday: 'long' });
}

/** N calendar days starting at the first logged day, stopping at the last day that could hold entries. */
export function oldestDaysRange(firstLogged: string, lastLogged: string, n: number) {
  const cap = lastLogged > today() ? lastLogged : today();
  const end = addDays(firstLogged, n - 1);
  return { start: firstLogged, end: end > cap ? cap : end };
}
