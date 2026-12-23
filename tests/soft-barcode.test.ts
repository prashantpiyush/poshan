import { expect, it } from 'vitest';
import { createJudge, printedMatches, readSoft } from '../src/lib/softBarcode';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'], flip = (s: string) => [...s].map((c) => (c === '0' ? '1' : '0')).join(''), turn = (s: string) => [...s].reverse().join('');
/** Fictional code 2000000001012; a first digit of 2 means the pattern LLGGLG. */
const BITS = `101${[...'000000'].map((d, i) => ('LLGGLG'[i] === 'L' ? L[+d] : turn(flip(L[+d])))).join('')}01010${[...'001012'].map((d) => flip(L[+d])).join('')}101`;
let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
/** A small, tilted barcode with bars blurred into each other, as a laptop camera shows it. */
function picture(bits: string, zoom: number) {
  const width = Math.round(600 * zoom), height = Math.round(400 * zoom), data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const X = x / zoom - 296, Y = y / zoom - 204, u = (X + Y * 0.04) / 2.8 + 47.5, v = Math.abs(Y - X * 0.04); let c = 60;
    if (u > -11 && u < 106 && v < 75) { let s = 0, n = 0; if (v < 62) for (let j = -6; j <= 6; j++) { const g = Math.exp(-((j / 3 / 0.6) ** 2) / 2); s += g * Number(bits[Math.floor(u + j / 3)] ?? 0); n += g; } c = 200 - 130 * (n ? s / n : 0); }
    data[y * width + x] = c + (rnd() - 0.5) * 16;
  }
  return { data, width, height };
}
it('reads blurred bars', () => expect([1, 1.25, 0.9, 1.4, 1.1].map((z) => readSoft(picture(BITS, z))?.text)).toContain('2000000001012'));
it('accepts a number only when the printed digits agree, however often the bars repeat', () => {
  const j = createJudge(); for (let i = 0; i < 9; i++) expect(j.bars('2000000001029')).toBeUndefined();
  expect(j.digits(['1800-419-9000'])).toBeUndefined(); j.bars('2000000001012'); expect(j.digits(['2 000000 001012'])).toBe('2000000001012');
});
it('compares printed digits, allowing for the long bars and one missing digit', () => {
  expect(['2000000001012', '2100000010010121', '20000000001012', '000000001012', '200000000101', '2000000001029', '1800-419-9000'].map((t) => printedMatches('2000000001012', t))).toEqual([true, true, true, true, true, false, false]);
});
