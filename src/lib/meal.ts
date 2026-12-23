import type { Meal } from './types';
/** A sensible starting meal for the time of day; always changeable. */
export function mealNow(h = new Date().getHours()): Meal { return h >= 5 && h < 11 ? 'breakfast' : h >= 12 && h < 16 ? 'lunch' : h >= 19 ? 'dinner' : 'snacks'; }
