import { BookOpen, ChartLine, CookingPot, Salad, ScanBarcode, Settings as Gear } from 'lucide-react';
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { SessionBanner } from './components/Status';
import { Button, cx, FAB, UIProvider } from './components/ui';
import { useRoute } from './lib/route';
import { Backup } from './pages/Backup';
import { Diary } from './pages/Diary';
import { Foods } from './pages/Foods';
import { Recipes } from './pages/Recipes';
import { Scan } from './pages/Scan';
import { Settings } from './pages/Settings';

const Trends = lazy(() => import('./pages/Trends'));
const NAV = [['diary', 'Diary', BookOpen], ['foods', 'Foods', Salad], ['recipes', 'Recipes', CookingPot], ['trends', 'Trends', ChartLine], ['settings', 'Settings', Gear]] as const;

export function Logo({ size = 32 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden><rect width="64" height="64" rx="15" fill="#1f8a4c" /><path d="M12 33h40a20 20 0 0 1-40 0Z" fill="#fff" /><path d="M32 29c0-9 5-15 14-16 1 9-4 16-14 16Zm-2 0c-1-7-5-11-12-12 0 7 4 12 12 12Z" fill="#c9ecd5" /></svg>;
}

export function App() {
  const { page, params } = useRoute(), tab = page === 'backup' ? 'settings' : page === 'scan' ? '' : page;
  useEffect(() => { scrollTo(0, 0); document.querySelector('main')?.scrollTo(0, 0); }, [page]);
  const view = page === 'foods' ? <Foods /> : page === 'recipes' ? <Recipes /> : page === 'trends' ? <Trends /> : page === 'settings' ? <Settings /> : page === 'backup' ? <Backup /> : page === 'scan' ? <Scan params={params} /> : <Diary params={params} />;
  return (
    <UIProvider>
      <aside className="fixed inset-y-0 left-0 hidden w-56 flex-col border-r border-line bg-white px-3 py-5 lg:flex">
        <a href="#/diary" className="mb-6 flex items-center gap-3 px-2"><Logo size={36} /><span><span className="block text-lg leading-tight font-semibold">Poshan</span><span className="block text-xs text-muted">Indian Food Diary</span></span></a>
        <nav aria-label="Main" className="space-y-1">{NAV.map(([id, label, Icon]) => <a key={id} href={`#/${id}`} aria-current={tab === id ? 'page' : undefined} className={cx('flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium', tab === id ? 'bg-leaf-soft text-leaf-dark' : 'text-muted hover:bg-canvas hover:text-ink')}><Icon size={20} />{label}</a>)}</nav>
        <a href="#/scan" className="mt-6 flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-leaf text-[15px] font-medium text-white hover:bg-leaf-dark"><ScanBarcode size={20} />Scan barcode</a>
        <p className="mt-auto px-2 text-xs text-muted">Private: your data stays in this browser.</p>
      </aside>
      <main className="max-lg:fixed max-lg:inset-x-0 max-lg:top-0 max-lg:bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] max-lg:overflow-x-hidden max-lg:overflow-y-auto max-lg:overscroll-contain pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] pt-[max(1rem,env(safe-area-inset-top))] pb-24 lg:ml-56 lg:pr-8 lg:pl-8 lg:pt-6 lg:pb-10">
        <SessionBanner />
        <Boundary key={page}><Suspense fallback={<p className="p-8 text-center text-muted">Loading…</p>}>{view}</Suspense></Boundary>
      </main>
      {tab === 'diary' && <a href="#/scan" aria-label="Scan barcode" className={FAB}><ScanBarcode size={26} /></a>}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        {NAV.map(([id, label, Icon]) => <a key={id} href={`#/${id}`} aria-current={tab === id ? 'page' : undefined} className={cx('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', tab === id ? 'text-leaf-dark' : 'text-muted')}><Icon size={23} strokeWidth={tab === id ? 2.4 : 1.9} />{label}</a>)}
      </nav>
      <UpdatePrompt />
    </UIProvider>
  );
}

function UpdatePrompt() {
  const { needRefresh: [ready, setReady], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) { if (reg) { const check = () => { if (!document.hidden && navigator.onLine) void reg.update().catch(() => {}); }; document.addEventListener('visibilitychange', check); setInterval(check, 3600000); } },
  });
  if (!ready) return null;
  return <div role="status" className="fixed inset-x-4 bottom-[calc(8.75rem+env(safe-area-inset-bottom))] z-20 mx-auto max-w-md rounded-xl border border-line bg-white p-4 shadow-lg lg:right-6 lg:bottom-6 lg:left-auto"><p className="text-sm"><strong>A new version is ready.</strong> Updating reloads the app. Your data is not affected.</p><div className="mt-3 flex justify-end gap-2"><Button onClick={() => setReady(false)}>Later</Button><Button variant="primary" onClick={() => void updateServiceWorker(true)}>Update</Button></div></div>;
}

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() { return this.state.error ? <div className="card mx-auto max-w-md p-6 text-center"><p className="font-semibold">Something went wrong on this screen</p><p className="mt-1 text-sm text-muted">Your saved data has not been changed. {this.state.error.message}</p><Button className="mt-4" onClick={() => location.reload()}>Reload</Button></div> : this.props.children; }
}
