export const cleanBarcode = (s: string) => s.replace(/[\s-]/g, '');

export function gtinValid(code: string): boolean {
  if (!/^\d+$/.test(code)) return false;
  const d = [...code].map(Number), check = d.pop()!;
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** Expand an 8-digit UPC-E code to its UPC-A equivalent. */
export function upcEtoA(e: string): string | undefined {
  if (!/^[01]\d{7}$/.test(e)) return undefined;
  const [n, a, b, c, d, f, g, chk] = e;
  const body = g <= '2' ? `${a}${b}${g}0000${c}${d}${f}` : g === '3' ? `${a}${b}${c}00000${d}${f}` : g === '4' ? `${a}${b}${c}${d}00000${f}` : `${a}${b}${c}${d}${f}0000${g}`;
  const full = n + body + chk;
  return gtinValid(full) ? full : undefined;
}

export type BarcodeCheck = { ok: true; code: string } | { ok: false; reason: string };
/** Canonical form: EAN-8 stays 8 digits, everything else becomes EAN-13 so UPC-A and its zero-padded twin match. */
export function normalizeBarcode(raw: string, format?: string): BarcodeCheck {
  const code = cleanBarcode(raw);
  if (!/^\d+$/.test(code)) return { ok: false, reason: 'A barcode contains digits only.' };
  if (code.length === 8) {
    if (format !== 'UPCE' && gtinValid(code)) return { ok: true, code };
    const a = upcEtoA(code);
    return a ? { ok: true, code: '0' + a } : { ok: false, reason: 'The check digit does not match. Please re-check the number.' };
  }
  if (code.length !== 12 && code.length !== 13) return { ok: false, reason: 'Enter 8, 12 or 13 digits (EAN-8, UPC-E, UPC-A or EAN-13).' };
  if (!gtinValid(code)) return { ok: false, reason: 'The check digit does not match. Please re-check the number.' };
  return { ok: true, code: code.padStart(13, '0') };
}
