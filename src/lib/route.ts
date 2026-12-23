import { useSyncExternalStore } from 'react';
import { hasPrevious, setHash } from './sheets';
const sub = (l: () => void) => { addEventListener('hashchange', l); return () => removeEventListener('hashchange', l); };
export function useRoute() {
  const hash = useSyncExternalStore(sub, () => location.hash);
  const [path, query] = hash.replace(/^#\/?/, '').split('?');
  return { page: path || 'diary', params: new URLSearchParams(query) };
}
export const go = (page: string, params?: Record<string, string>, replace = false) => { setHash(`/${page}${params ? '?' + new URLSearchParams(params) : ''}`, replace); };
/** Returns to the page the user came from, or to `fallback` when the app was opened on this page. */
export const goBack = (fallback: string) => { if (hasPrevious()) history.back(); else go(fallback, undefined, true); };
