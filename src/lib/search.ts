/** Searching foods by name: which match, in what order, and what to offer when none does. */
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Every word typed must appear somewhere. */
export const matchesText = (text: string, q: string) => { const hay = text.toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w)); };
/** Lower comes first: the name starts with the text, a word of the name does, it is somewhere in the name, or only another search word matched. */
export function nameRank(name: string, q: string): number {
  const n = name.toLowerCase(), t = q.trim().toLowerCase();
  return !t || n.startsWith(t) ? 0 : words(n).some((w) => w.startsWith(words(t)[0] ?? t)) ? 1 : n.includes(t) ? 2 : 3;
}

/** Says how a dish is made or served, not what it is, so it is not enough to call two dishes similar. */
const WEAK = new Set(['and', 'with', 'without', 'the', 'fried', 'fry', 'dry', 'hot', 'cold', 'plain', 'special', 'sweet', 'steamed', 'boiled', 'roasted', 'home', 'street', 'style', 'masala', 'veg', 'vegetable', 'mix', 'mixed', 'half', 'full', 'small', 'large', 'no', 'indian', 'fresh']);
const typo = (a: string, b: string) => { // one letter added, missing or different
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const rest = (s: string, k: number) => s.slice(i + k);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1);
};
const same = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))) || typo(a, b);
/** The closest foods for a name that is not in the list. A rare shared word counts for more than a common one, and the last word typed usually names the dish. */
export function similar<T>(q: string, items: { item: T; text: string }[], limit = 5): T[] {
  const asked = [...new Set(words(q).filter((w) => w.length > 2))], texts = items.map((i) => words(i.text));
  const hits = asked.map((w) => texts.map((t) => t.some((x) => same(w, x))));
  const main = asked.filter((w) => !WEAK.has(w)).at(-1);
  const value = asked.map((w, k) => { const n = hits[k].filter(Boolean).length; return n ? Math.log(1 + items.length / n) * (WEAK.has(w) ? 0.2 : w === main ? 1.5 : 1) : 0; });
  return items.map((i, n) => ({ item: i.item, strong: asked.some((w, k) => hits[k][n] && !WEAK.has(w)), score: asked.reduce((sum, _, k) => sum + (hits[k][n] ? value[k] : 0), 0) }))
    .filter((x) => x.strong).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.item);
}

/** Recently logged first, then the user's own foods and recipes, then the built-in ones; within each, the best match by name. Otherwise the order given is kept. */
export function inOrder<T extends { id: string }>(items: T[], q: string, recent: string[], about: (i: T) => { name: string; builtIn: boolean }): T[] {
  const last = (i: T) => { const n = recent.indexOf(i.id); return n < 0 ? Infinity : n; };
  const keyed = items.map((item) => { const { name, builtIn } = about(item); return { item, keys: [last(item), Number(builtIn), nameRank(name, q)] }; });
  return keyed.sort((a, b) => { for (let k = 0; k < 3; k++) if (a.keys[k] !== b.keys[k]) return a.keys[k] - b.keys[k]; return 0; }).map((x) => x.item);
}
