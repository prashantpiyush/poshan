/**
 * Finds and reads the text of a nutrition label with two small neural networks: one marks where text is, one reads a strip of it.
 * This file holds everything around the networks and has no browser dependencies; `labelReader.worker.ts` runs it.
 */
import { nutrientOf } from './ocrParse';

export interface Tensor { data: Float32Array; dims: readonly number[] }
export interface Models { detect: (t: Tensor) => Promise<Tensor>; read: (t: Tensor) => Promise<Tensor>; /** Characters by class number; class 0 means "nothing". */ chars: string[] }
export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
/** A strip of text: its centre, size and slope (tilt of the baseline). */
export interface Strip { x: number; y: number; w: number; h: number; slope: number }
export interface ReadWord extends Strip { text: string; confidence: number }

const LONG_SIDE = 1600, HEIGHT = 48;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;

/** Samples a tilted strip into blue, green and red planes, averaging when shrinking. */
function sample(p: Pixels, s: Strip, w: number, h: number, norm: (v: number, channel: number) => number): Float32Array {
  const out = new Float32Array(3 * w * h), kx = s.w / w, ky = s.h / h, nx = Math.max(1, Math.round(kx)), ny = Math.max(1, Math.round(ky)), { data: d, width: W, height: H } = p, n = nx * ny * 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const dx = (x + (i + 0.5) / nx) * kx - s.w / 2, X = Math.max(0, Math.min(W - 1.001, s.x + dx - 0.5)), Y = Math.max(0, Math.min(H - 1.001, s.y + dx * s.slope + (y + (j + 0.5) / ny) * ky - s.h / 2 - 0.5));
      const ix = X | 0, iy = Y | 0, fx = X - ix, fy = Y - iy, a = (iy * W + ix) * 4, c = a + W * 4, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy;
      r += d[a] * A + d[a + 4] * B + d[c] * C + d[c + 4] * D; g += d[a + 1] * A + d[a + 5] * B + d[c + 1] * C + d[c + 5] * D; b += d[a + 2] * A + d[a + 6] * B + d[c + 2] * C + d[c + 6] * D;
    }
    const i = y * w + x; out[i] = norm(b / n, 0); out[w * h + i] = norm(g / n, 1); out[2 * w * h + i] = norm(r / n, 2);
  }
  return out;
}

/** One smooth tilt for the whole label, changing steadily from top to bottom as perspective does. The tilt measured on a single word is too rough to join rows. */
export function fitTilt(strips: Strip[]): (y: number) => number {
  const mid = median(strips.map((s) => s.slope));
  let use = strips.filter((s) => Math.abs(s.slope - mid) < 0.06), a = mid, b = 0, my = 0;
  for (let pass = 0; pass < 3 && use.length >= 6; pass++) {
    const weight = (s: Strip) => (s.w / s.h) ** 2, W = use.reduce((t, s) => t + weight(s), 0);
    my = use.reduce((t, s) => t + weight(s) * s.y, 0) / W; a = use.reduce((t, s) => t + weight(s) * s.slope, 0) / W;
    const v = use.reduce((t, s) => t + weight(s) * (s.y - my) ** 2, 0); b = v ? use.reduce((t, s) => t + weight(s) * (s.y - my) * (s.slope - a), 0) / v : 0;
    const off = (s: Strip) => Math.abs(s.slope - a - b * (s.y - my)), limit = Math.max(0.004, 2 * median(use.map(off)));
    use = use.filter((s) => off(s) <= limit);
  }
  return (y) => a + b * (y - my);
}

export async function findText(p: Pixels, m: Models): Promise<Strip[]> {
  const k = LONG_SIDE / Math.max(p.width, p.height), w = Math.max(32, Math.round((p.width * k) / 32) * 32), h = Math.max(32, Math.round((p.height * k) / 32) * 32), mean = [0.485, 0.456, 0.406], dev = [0.229, 0.224, 0.225];
  const map = (await m.detect({ data: sample(p, { x: p.width / 2, y: p.height / 2, w: p.width, h: p.height, slope: 0 }, w, h, (v, c) => (v - mean[c]) / dev[c]), dims: [1, 3, h, w] })).data;
  const seen = new Uint8Array(w * h), st = new Int32Array(w * h), found: (Strip & { long: boolean })[] = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || map[i] <= 0.3) continue;
    let n = 1, sum = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; st[0] = i; seen[i] = 1;
    for (let q = 0; q < n; q++) {
      const j = st[q], x = j % w, y = (j / w) | 0;
      sum += map[j]; sx += x; sy += y; sxx += x * x; sxy += x * y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const [e, ok] of [[j - 1, x > 0], [j + 1, x < w - 1], [j - w, y > 0], [j + w, y < h - 1]] as const) if (ok && !seen[e] && map[e] > 0.3) { seen[e] = 1; st[n++] = e; }
    }
    if (n < 12 || sum / n < 0.5) continue;
    const long = x1 - x0 > 3 * (y1 - y0), slope = long ? (sxy - (sx * sy) / n) / (sxx - (sx * sx) / n) : 0;
    let lo = Infinity, hi = -Infinity;
    for (let q = 0; q < n; q++) { const t = ((st[q] / w) | 0) - slope * (st[q] % w); if (t < lo) lo = t; if (t > hi) hi = t; }
    const bw = x1 - x0 + 1, bh = hi - lo + 1, grow = (bw * bh * 1.6) / (bw + bh), cx = (x0 + x1 + 1) / 2, sX = p.width / w, sY = p.height / h; // the network marks a shrunken core of each word
    if (bh > bw * 1.5) continue; // sideways lettering
    found.push({ x: cx * sX, y: ((lo + hi + 1) / 2 + slope * cx) * sY, w: (bw + grow) * sX, h: (bh + grow) * sY, slope: (slope * sY) / sX, long });
  }
  const tilt = fitTilt(found.filter((f) => f.long));
  return found.map(({ long: _, ...s }) => ({ ...s, slope: tilt(s.y) }));
}

export async function readStrip(p: Pixels, s: Strip, m: Models): Promise<{ text: string; confidence: number }> {
  const w = Math.max(HEIGHT, Math.round((HEIGHT * s.w) / s.h)), { data, dims } = await m.read({ data: sample(p, s, w, HEIGHT, (v) => v * 2 - 1), dims: [1, 3, HEIGHT, w] }), [, T, C] = dims;
  let text = '', last = 0, sum = 0, n = 0;
  for (let t = 0; t < T; t++) {
    let best = 0, top = data[t * C];
    for (let c = 1; c < C; c++) { const v = data[t * C + c]; if (v > top && (m.chars[c] ?? '\uffff') <= '~') { top = v; best = c; } }
    if (best && best !== last) { text += m.chars[best]; sum += top; n++; }
    last = best;
  }
  return { text: text.trim(), confidence: n ? (sum / n) * 100 : 0 };
}

/** Joins strips into table rows, following each row's own slope, because photos are rarely square to the pack. */
export function toRows<T extends Strip>(words: T[]): T[][] {
  const rows: T[][] = [];
  for (const w of [...words].sort((a, b) => a.x - a.w / 2 - (b.x - b.w / 2))) {
    let best: T[] | undefined, gap = Infinity;
    for (const r of rows) { const l = r.at(-1)!, d = Math.abs(l.y + (w.x - l.x) * l.slope - w.y); if (d < gap && d < Math.min(l.h, w.h) * 0.5 && w.x - w.w / 2 > l.x + l.w / 2 - l.h * 0.6) { gap = d; best = r; } }
    if (best) best.push(w); else rows.push([w]);
  }
  return rows.sort((a, b) => a[0].y - b[0].y);
}

const NUMBER = /^[<(]?\d+([.,]\d+)?\s*(k?cal|kj|m?g|ml)?\)?$/i, digits = (t: string) => t.replace(/\D/g, '');
const SHARE = /^\W*(%|rda|dv|gda)/i;

/** Several readings of the same number: the digits most often seen win, and a decimal point seen once is kept, because faint ones are usually missed. */
export function vote(reads: { text: string; confidence: number }[]): { text: string; confidence: number } | undefined {
  const by = new Map<string, { text: string; confidence: number }[]>();
  for (const r of reads) if (NUMBER.test(r.text)) by.set(digits(r.text), [...(by.get(digits(r.text)) ?? []), r]);
  const total = (v: { confidence: number }[]) => v.reduce((a, b) => a + b.confidence, 0), top = [...by.values()].sort((a, b) => total(b) - total(a))[0];
  if (!top) return undefined;
  const pointed = top.filter((r) => /[.,]/.test(r.text)), pick = (pointed.length ? pointed : top).reduce((a, b) => (b.confidence > a.confidence ? b : a)), agree = top.length / reads.length;
  return { text: pick.text, confidence: agree < 0.6 || (pointed.length && pointed.length < top.length / 2) ? Math.min(pick.confidence, 60) : pick.confidence };
}

async function readPass(p: Pixels, m: Models, onProgress: (share: number) => void): Promise<{ rows: ReadWord[][]; size: number }> {
  const strips = await findText(p, m), words: ReadWord[] = [];
  for (const [i, s] of strips.entries()) { const r = await readStrip(p, s, m); if (r.text) words.push({ ...s, ...r }); onProgress((i + 1) / strips.length); }
  const size = median(words.filter((w) => NUMBER.test(w.text)).map((w) => w.h)) || median(words.map((w) => w.h));
  // The "% RDA" column is never a nutrient value. Its percent signs are easily misread as digits, so the whole column is left out.
  const shares = words.filter((w) => SHARE.test(w.text) && w.text.length < 22 && !/stand|recommend/i.test(w.text));
  const kept = words.filter((w) => shares.includes(w) || w.w > size * 4 || !shares.some((s) => w.y > s.y && Math.abs(w.x - s.x) < Math.max(s.w / 2, size)));
  return { rows: toRows(kept), size };
}
const labelOf = (row: ReadWord[]) => row.find((w) => nutrientOf(w.text));

export async function readLabel(p: Pixels, m: Models, onProgress: (share: number) => void = () => {}): Promise<ReadWord[][]> {
  let { rows, size } = await readPass(p, m, (v) => onProgress(v * 0.4));
  // If the table fills only part of the photo, look again at that part alone, where the text is larger.
  const named = rows.filter(labelOf);
  if (named.length >= 3) {
    const all = named.flatMap((r) => r.slice(r.indexOf(labelOf(r)!))), edge = (f: (w: ReadWord) => number, pick: (...v: number[]) => number) => pick(...all.map(f));
    const x0 = Math.max(0, Math.floor(edge((w) => w.x - w.w / 2, Math.min) - size * 2)), x1 = Math.min(p.width, Math.ceil(edge((w) => w.x + w.w / 2, Math.max) + size * 6)), y0 = Math.max(0, Math.floor(edge((w) => w.y, Math.min) - size * 8)), y1 = Math.min(p.height, Math.ceil(edge((w) => w.y, Math.max) + size * 6)), w = x1 - x0, h = y1 - y0;
    if (Math.max(w, h) < Math.max(p.width, p.height) * 0.85) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) data.set(p.data.subarray(((y + y0) * p.width + x0) * 4, ((y + y0) * p.width + x1) * 4), y * w * 4);
      const crop = { data, width: w, height: h }, closer = await readPass(crop, m, (v) => onProgress(0.4 + v * 0.4));
      if (closer.rows.filter(labelOf).length >= named.length) { p = crop; ({ rows, size } = closer); }
    }
  }
  // Numbers sit in columns. Each one is read again at several sizes, and a number that was missed is looked for where its column crosses the row.
  const cols: ReadWord[][] = [];
  for (const w of rows.flat().filter((v) => NUMBER.test(v.text)).sort((a, b) => a.y - b.y)) { const c = cols.find((v) => Math.abs(v.at(-1)!.x - w.x) < size * 1.2); if (c) c.push(w); else cols.push([w]); }
  const tables = cols.filter((c) => c.length >= 3), tasks = rows.filter(labelOf);
  for (const [i, row] of tasks.entries()) {
    const label = labelOf(row)!;
    for (const col of tables) {
      const own = row.find((w) => w !== label && col.includes(w)), near = own ?? [...col].sort((a, b) => Math.abs(a.y - label.y) - Math.abs(b.y - label.y))[0];
      if (near.x < label.x) continue;
      const at = label.y + (near.x - label.x) * label.slope;
      if (!own && Math.abs(near.y - at) < size * 0.6 && !labelOf(rows.find((r) => r.includes(near))!)) { const from = rows.find((r) => r.includes(near))!; from.splice(from.indexOf(near), 1); row.push(near); continue; } // it is there, but was not joined to this row
      const x = near.x, y = own ? own.y : at, wide = Math.min(size * 4, median(col.map((c) => c.w)) * 1.25), reads: { text: string; confidence: number }[] = own ? [own] : [];
      for (const [kh, kw] of [[0.85, 1], [1, 1], [1.15, 1], [1, 1.2], [1.3, 1.2]]) reads.push(await readStrip(p, { x, y, w: Math.max(own?.w ?? 0, wide * kw), h: size * kh, slope: label.slope }, m));
      const v = vote(reads);
      if (own) { if (v) Object.assign(own, v); } else if (v && v.confidence >= 60) row.push({ x, y, w: wide, h: size, slope: label.slope, ...v });
    }
    onProgress(0.8 + (0.2 * (i + 1)) / tasks.length);
  }
  return rows.filter((r) => r.length).map((r) => r.sort((a, b) => a.x - b.x));
}

/** The number under a barcode, from a straightened picture in which the bars are centred and fill two thirds of the width. How far down the digits are depends on the pack, so several heights are tried. */
export async function readNumbers(p: Pixels, m: Models): Promise<string[]> {
  const out: string[] = [];
  for (let y = 0.52; y < 0.9; y += 0.032) for (const h of [0.08, 0.097]) { const { text } = await readStrip(p, { x: p.width / 2, y: y * p.height, w: p.width * 0.77, h: h * p.height, slope: 0 }, m), n = text.replace(/\D/g, '').length; if (n >= 12 && n <= 19) out.push(text); }
  return out;
}
