/**
 * Reads EAN-13 and UPC-A barcodes that are too blurred for a normal reader, as with fixed-focus laptop cameras.
 * Instead of looking for sharp edges, it compares the picture with what every digit would look like when blurred,
 * and uses the check digit to choose. It can be wrong, so callers must see the same result more than once.
 */
export interface Luma { data: Uint8Array | Uint8ClampedArray; width: number; height: number }
export interface SoftRead { text: string; /** Average match, up to 1. */ score: number; /** Lead over the next possible number. */ margin: number; /** Where the bars are: centre, width, and tilt in radians. */ at: { x: number; y: number; width: number; tilt: number } }

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const flip = (s: string) => [...s].map((c) => (c === '0' ? '1' : '0')).join(''), turn = (s: string) => [...s].reverse().join('');
const R = L.map(flip), G = R.map(turn), PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const SUB = 4, SPAN = 9 * SUB; // samples per bar unit; each digit is compared together with one unit on both sides

function shape(bits: string, sigma: number): Float32Array {
  const at = (m: number) => (bits[m] === '1' ? 1 : bits[m] === '0' ? 0 : 0.5), out = new Float32Array(SPAN);
  let mean = 0;
  for (let i = 0; i < SPAN; i++) {
    const x = (i + 0.5) / SUB + 1; let v = 0, w = 0; // `bits` carries two units of context on each side
    for (let k = -12; k <= 12; k++) { const g = Math.exp(-((k / SUB / sigma) ** 2) / 2); v += g * at(Math.floor(x + k / SUB)); w += g; }
    mean += out[i] = v / w;
  }
  mean /= SPAN; let n = 0;
  for (let i = 0; i < SPAN; i++) n += (out[i] -= mean) ** 2;
  n = Math.sqrt(n); for (let i = 0; i < SPAN; i++) out[i] /= n;
  return out;
}
// The units next to a digit are known, because every left digit starts light and ends dark, and right digits the reverse.
const SHAPES = [0.45, 0.75, 1.15].map((s) => ({ L: L.map((b) => shape(`01${b}01`, s)), G: G.map((b) => shape(`01${b}01`, s)), R: R.map((b) => shape(`10${b}10`, s)) }));

// The fixed bars at the start, middle and end, with the light margin outside.
const GUARDS = [0.45, 0.75, 1.15].map((s) => ([[-4, '0000001010?'], [44, '??1010101??'], [90, '???01010000']] as const).map(([m, b]) => [m, shape(b, s)] as const));

/** Where the bars are and which way they run, from the direction of brightness changes. */
function locate(p: Luma): { cx: number; cy: number; ux: number; uy: number; half: number; tall: number } | undefined {
  const B = Math.max(8, Math.round(p.width / 80)), gw = Math.floor(p.width / B), gh = Math.floor(p.height / B), xx = new Float32Array(gw * gh), xy = new Float32Array(gw * gh), yy = new Float32Array(gw * gh), power = new Float32Array(gw * gh), step = Math.max(1, Math.round(p.width / 640));
  for (let y = step; y < gh * B - step; y += step) for (let x = step; x < gw * B - step; x += step) {
    const i = y * p.width + x, gx = p.data[i + step] - p.data[i - step], gy = p.data[i + step * p.width] - p.data[i - step * p.width], c = Math.floor(y / B) * gw + Math.floor(x / B);
    xx[c] += gx * gx; xy[c] += gx * gy; yy[c] += gy * gy;
  }
  const around = (a: Float32Array, x: number, y: number) => { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -2; i <= 2; i++) if (x + i >= 0 && x + i < gw && y + j >= 0 && y + j < gh) s += a[(y + j) * gw + x + i]; return s; };
  let best = 0, at = -1;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const v = power[y * gw + x] = around(xx, x, y) - 2.5 * around(yy, x, y); if (v > best) { best = v; at = y * gw + x; } }
  if (at < 0) return undefined;
  // Grow over neighbouring cells that are also strongly striped.
  const seen = new Set([at]), q = [at]; let A = 0, C = 0, D = 0;
  for (const c of q) { const x = c % gw, y = (c / gw) | 0; A += xx[c]; C += xy[c]; D += yy[c]; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + i, Y = y + j, n = Y * gw + X; if (X >= 0 && Y >= 0 && X < gw && Y < gh && !seen.has(n) && power[n] > best * 0.08) { seen.add(n); q.push(n); } } }
  if (q.length < 12) return undefined;
  const a = 0.5 * Math.atan2(2 * C, A - D), ux = Math.cos(a), uy = Math.sin(a), us: number[] = [], vs: number[] = [];
  for (const c of q) { const x = ((c % gw) + 0.5) * B, y = (((c / gw) | 0) + 0.5) * B; us.push(x * ux + y * uy); vs.push(-x * uy + y * ux); }
  us.sort((m, n) => m - n); vs.sort((m, n) => m - n);
  const cut = (v: number[], f: number) => v[Math.min(v.length - 1, Math.floor(v.length * f))], u0 = cut(us, 0.01), u1 = cut(us, 0.99), v0 = cut(vs, 0.05), v1 = cut(vs, 0.95), u = (u0 + u1) / 2, v = (v0 + v1) / 2;
  return { cx: u * ux - v * uy, cy: u * uy + v * ux, ux, uy, half: (u1 - u0) / 2, tall: v1 - v0 };
}

/** The best number that satisfies the check digit, and its lead over the second best. `s[i][k][d]` scores digit d at place i. */
function choose(left: { L: Float32Array; G: Float32Array }[], right: Float32Array[]): { text: string; total: number; margin: number } {
  let top = { text: '', total: -Infinity }, second = -Infinity;
  for (let first = 0; first < 10; first++) {
    // For every checksum remainder keep the two best numbers so far.
    let states: [number, string][][] = Array.from({ length: 10 }, () => []); states[first].push([0, String(first)]);
    for (let i = 0; i < 12; i++) {
      const sc = i < 6 ? left[i][PARITY[first][i] as 'L' | 'G'] : right[i - 6], w = i % 2 ? 1 : 3, next: [number, string][][] = Array.from({ length: 10 }, () => []);
      for (let m = 0; m < 10; m++) for (const [v, t] of states[m]) for (let d = 0; d < 10; d++) { const b = next[(m + d * w) % 10], n = v + sc[d]; if (b.length < 2) { b.push([n, t + d]); if (b.length === 2 && b[1][0] > b[0][0]) b.reverse(); } else if (n > b[0][0]) { b[1] = b[0]; b[0] = [n, t + d]; } else if (n > b[1][0]) b[1] = [n, t + d]; }
      states = next;
    }
    for (const [v, t] of states[0]) if (v > top.total) { second = top.total; top = { text: t, total: v }; } else if (v > second) second = v;
  }
  return { ...top, margin: top.total - second };
}

export function readSoft(p: Luma): SoftRead | undefined {
  const at = locate(p);
  if (!at || at.half * 2 < 95) return undefined;
  const N = Math.ceil(at.half * 2), D = 2, line = new Float32Array(2 * N * D + 1);
  type Fit = { quality: number; x0: number; unit: number; blur: number; rev: boolean; band: number };
  const bands = [-0.22, 0, 0.22].map((o) => {
    const l = line.slice(), r = Math.max(1, Math.round(at.tall * 0.14));
    for (let i = 0; i < l.length; i++) { const t = i / D - N; let s = 0, n = 0; for (let v = -r; v <= r; v++) { const w = v + o * at.tall, x = at.cx + t * at.ux - w * at.uy, y = at.cy + t * at.uy + w * at.ux, X = Math.floor(x), Y = Math.floor(y); if (X < 0 || Y < 0 || X >= p.width - 1 || Y >= p.height - 1) continue; const fx = x - X, fy = y - Y, k = Y * p.width + X; s += (p.data[k] * (1 - fx) + p.data[k + 1] * fx) * (1 - fy) + (p.data[k + p.width] * (1 - fx) + p.data[k + p.width + 1] * fx) * fy; n++; } l[i] = n ? -s / n : 0; } // dark bars are high
    return l;
  });
  const win = new Float32Array(SPAN);
  const load = (l: Float32Array, f: Fit, start: number) => {
    let mean = 0, n = 0;
    for (let i = 0; i < SPAN; i++) { const m = start - 1 + (i + 0.5) / SUB, x = (f.x0 + (f.rev ? 95 - m : m) * f.unit + N) * D, X = Math.floor(x); mean += win[i] = X < 0 || X >= l.length - 1 ? 0 : l[X] * (1 - x + X) + l[X + 1] * (x - X); }
    mean /= SPAN; for (let i = 0; i < SPAN; i++) n += (win[i] -= mean) ** 2;
    n = Math.sqrt(n) || 1; for (let i = 0; i < SPAN; i++) win[i] /= n;
  };
  const dot = (t: Float32Array) => { let s = 0; for (let i = 0; i < SPAN; i++) s += win[i] * t[i]; return s; };
  const place = (k: number) => (k < 6 ? 3 + 7 * k : 50 + 7 * (k - 6));
  /** How barcode-like this position is: the fixed bars at both ends and in the middle, and the best digit at each place. */
  const quality = (f: Fit) => {
    const l = bands[f.band], S = SHAPES[f.blur]; let q = 0;
    for (const [start, t] of GUARDS[f.blur]) { load(l, f, start); q += dot(t); }
    for (let k = 0; k < 12; k++) { load(l, f, place(k)); let b = -1; for (const set of k < 6 ? [S.L, S.G] : [S.R]) for (const t of set) { const v = dot(t); if (v > b) b = v; } q += b; }
    return q;
  };
  const guess = (at.half * 2) / 95, range = (from: number, to: number, by: number) => Array.from({ length: Math.floor((to - from) / by + 1.001) }, (_, i) => from + i * by);
  const search = (xs: number[], units: number[], blurs: number[], revs: boolean[], bs: number[], keep: number) => {
    const all: Fit[] = [];
    for (const band of bs) for (const rev of revs) for (const blur of blurs) for (const unit of units) for (const x of xs) { const f = { quality: 0, x0: x - (95 * unit) / 2, unit, blur, rev, band }; f.quality = quality(f); all.push(f); }
    all.sort((a, b) => b.quality - a.quality);
    const out: Fit[] = []; for (const f of all) { if (out.length === keep) break; if (!out.some((o) => o.rev === f.rev && o.band === f.band && Math.abs(o.x0 - f.x0) < guess && Math.abs(o.unit - f.unit) < guess * 0.015)) out.push(f); }
    return out;
  };
  const fits = search(range(-20 * guess, 20 * guess, 0.5 * guess), range(0.6 * guess, 1.1 * guess, 0.01 * guess), [1], [false, true], [1], 4).flatMap((c) => { const mid = c.x0 + (95 * c.unit) / 2; return search(range(mid - 0.6 * guess, mid + 0.6 * guess, 0.2 * guess), range(c.unit - 0.012 * guess, c.unit + 0.012 * guess, 0.004 * guess), [0, 1, 2], [c.rev], [0, 1, 2], 2); });
  let best: SoftRead | undefined;
  for (const f of fits) {
    const S = SHAPES[f.blur], left: { L: Float32Array; G: Float32Array }[] = [], right: Float32Array[] = [];
    for (let k = 0; k < 12; k++) {
      const a = { L: new Float32Array(10).fill(-1), G: new Float32Array(10).fill(-1) }, r = new Float32Array(10).fill(-1);
      // Each digit may sit slightly off its place, because packs bend and lenses distort.
      for (const off of [-0.5, -0.25, 0, 0.25, 0.5]) { load(bands[f.band], f, place(k) + off); for (let d = 0; d < 10; d++) if (k < 6) { a.L[d] = Math.max(a.L[d], dot(S.L[d]) - off * off * 0.1); a.G[d] = Math.max(a.G[d], dot(S.G[d]) - off * off * 0.1); } else r[d] = Math.max(r[d], dot(S.R[d]) - off * off * 0.1); }
      if (k < 6) left.push(a); else right.push(r);
    }
    let guards = 0; for (const [start, t] of GUARDS[f.blur]) { load(bands[f.band], f, start); guards += dot(t); }
    const got = choose(left, right), score = (got.total + guards) / 15;
    if (!best || score > best.score) { const t = f.x0 + 47.5 * f.unit; best = { text: got.text, score, margin: got.margin, at: { x: at.cx + t * at.ux, y: at.cy + t * at.uy, width: 95 * f.unit, tilt: Math.atan2(at.uy, at.ux) } }; }
  }
  return best;
}

/**
 * Whether text read under the bars is this barcode number. The long bars at the start, middle and end reach down between the
 * digits and are often read as a digit or two, so extras are allowed there and nowhere else. Or one digit may be missing, but not both, or a neighbouring number could pass.
 */
export function printedMatches(code: string, printed: string): boolean {
  const d = printed.replace(/\D/g, '');
  const extras = (i: number, j: number, left: number): boolean => (i === code.length && j === d.length)
    || (i < code.length && code[i] === d[j] && extras(i + 1, j + 1, 2)) || (j < d.length && left > 0 && (i === 1 || i === 7 || i === 13) && extras(i, j + 1, left - 1));
  const oneMissing = d.length === 12 && [...code].some((_, i) => code.slice(0, i) + code.slice(i + 1) === d);
  return oneMissing || extras(0, 0, 2);
}
/** Accepts a blurred barcode only when the bars and the digits printed under them agree. The bars alone can be misread the same way again and again. */
export function createJudge() {
  const bars = new Set<string>(), printed: string[] = [];
  const verdict = () => [...bars].find((code) => printed.some((t) => printedMatches(code, t)));
  return {
    bars(code: string) { bars.add(code); return verdict(); },
    digits(texts: string[]) { printed.push(...texts); return verdict(); },
  };
}
