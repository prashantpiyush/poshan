/**
 * Page changes and open sheets share the browser history. While any sheet is open there is one extra entry, so the back
 * button and the iPhone edge-swipe close the sheet instead of changing the page behind it.
 */
type Entry = { close: () => void };
/** `at` counts the pages opened in this visit, so that Back knows whether there is one to return to. */
type State = { sheet?: boolean; at?: number } | null;
const stack: Entry[] = [];
let at = 0, leaving = false;
const guarded = () => !!(history.state as State)?.sheet;
const guard = () => history.pushState({ sheet: true, at }, '');
export const hasPrevious = () => at > 0;

export function registerSheet(e: Entry) {
  stack.push(e);
  if (!guarded()) guard();
  return () => {
    stack.splice(stack.indexOf(e), 1);
    // Deferred, because closing one sheet often opens the next or changes the page in the same step.
    setTimeout(() => { if (!stack.length && guarded() && !leaving) history.back(); }, 0);
  };
}
export function listenForBack() {
  at = (history.state as State)?.at ?? 0;
  history.replaceState({ at }, ''); // also clears what a reload with a sheet open leaves behind
  addEventListener('popstate', () => {
    if (!stack.length || guarded() || leaving) return;
    if (stack.length > 1) guard();
    stack.at(-1)!.close();
  });
  // Ordinary links arrive here without a state of their own.
  addEventListener('hashchange', () => { const s = history.state as State; if (s?.at !== undefined) at = s.at; else history.replaceState({ at: ++at }, ''); });
}
/** Changes the page. A sheet's extra entry is reused, so that Back never lands on it. With `replace`, the current page is dropped from the history. */
export function setHash(hash: string, replace = false) {
  const url = '#' + hash, show = () => dispatchEvent(new Event('hashchange')); // history calls do not announce themselves
  if (guarded() && replace) {
    leaving = true;
    addEventListener('popstate', () => { leaving = false; history.replaceState({ at }, '', url); show(); }, { once: true });
    return history.back();
  }
  if (guarded()) history.replaceState({ at: ++at }, '', url);
  else if (replace) history.replaceState({ at }, '', url);
  else if (location.hash !== url) history.pushState({ at: ++at }, '', url);
  show();
}
