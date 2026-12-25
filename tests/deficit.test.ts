import { describe, expect, it } from 'vitest';
import { deficitDays, sumDeficit } from '../src/lib/deficit';

const day = (n: number, eaten: number | null) => ({ date: `2026-12-0${n}`, eaten });
describe('calorie deficit', () => {
  const days = deficitDays([day(1, null), day(2, 1700), day(3, null), day(4, 2500), day(5, 400)], 2000, '2026-12-05');
  it('is goal minus eaten, and unknown on days without calories', () => {
    expect(days.map((d) => d.deficit)).toEqual([null, 300, null, -500, 1600]);
  });
  it('adds up finished days only, unchanged across a skipped day', () => {
    expect(days.map((d) => d.total)).toEqual([null, 300, 300, -200, null]);
    expect(sumDeficit(days)).toEqual({ total: -200, days: 2, under: 1 });
  });
  it('counts nothing when only today is logged', () => {
    expect(sumDeficit(deficitDays([day(5, 400)], 2000, '2026-12-05'))).toEqual({ total: 0, days: 0, under: 0 });
  });
});
