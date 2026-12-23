import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type PointerEvent, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useStorage } from '../db/storage';
import { registerSheet } from '../lib/sheets';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Live query that also re-runs when the storage backend changes. */
export function useLive<T>(fn: () => Promise<T>, deps: unknown[]): T | undefined {
  const { db } = useStorage();
  return useLiveQuery(fn, [...deps, db]);
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const V: Record<Variant, string> = {
  primary: 'bg-leaf text-white hover:bg-leaf-dark', secondary: 'bg-white border border-[#cfd6d0] hover:bg-canvas',
  ghost: 'text-leaf-dark hover:bg-leaf-soft', danger: 'bg-danger text-white hover:brightness-90',
};
export function Button({ variant = 'secondary', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" {...p} className={cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] px-4 text-[15px] font-medium transition-colors disabled:opacity-50', V[variant], className)} />;
}
export function IconButton({ label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} {...p} className={cx('inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-black/5 disabled:opacity-40', className)} />;
}

export function Field({ label, hint, error, unit, className, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { label: ReactNode; hint?: string; error?: string; unit?: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}{p.required && <span className="text-danger"> *</span>}</label>
      <div className="relative">
        <input id={id} autoComplete="off" data-autofocus={p.autoFocus || undefined} {...p} onChange={(e) => p.onChange(e.target.value)} aria-invalid={!!error} aria-describedby={hint || error ? id + 'h' : undefined} className={cx('control', unit && 'pr-14')} />
        {unit && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">{unit}</span>}
      </div>
      {(error || hint) && <p id={id + 'h'} className={cx('mt-1 text-[13px]', error ? 'text-danger' : 'text-muted')}>{error || hint}</p>}
    </div>
  );
}
export const NumField = (p: Parameters<typeof Field>[0]) => <Field inputMode="decimal" {...p} />;

export function SelectField<T extends string>({ label, value, onChange, options, className }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][]; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className="control">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}
export function Segmented<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string; dot?: boolean }[] }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-[10px] bg-[#e8ece8] p-1">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={cx('min-h-11 flex-1 rounded-[7px] px-1 text-sm leading-tight md:min-h-9 font-medium', o.value === value ? 'bg-white shadow-sm' : 'text-muted hover:text-ink')}>
          {o.label}{o.dot && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-leaf align-middle" title="Has values" />}
        </button>
      ))}
    </div>
  );
}
export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0 accent-leaf" /><span>{children}</span>
    </label>
  );
}
export function Note({ tone = 'info', children, action }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode; action?: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={cx('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] px-3.5 py-2.5 text-sm', tone === 'info' ? 'bg-leaf-soft text-leaf-dark' : tone === 'warn' ? 'bg-warn-soft text-warn' : 'bg-[#fdecea] text-danger')}>
      <div className="min-w-0 flex-1 basis-56">{children}</div>{action}
    </div>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="px-6 py-12 text-center"><p className="font-medium">{title}</p>{children && <div className="mx-auto mt-1 max-w-sm text-sm text-muted">{children}</div>}</div>;
}
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-semibold tracking-tight">{title}</h1><div className="flex flex-wrap gap-2">{children}</div></header>;
}
export function Bar({ value, goal, limit, label }: { value?: number; goal?: number; limit?: boolean; label: string }) {
  const pct = goal ? ((value ?? 0) / goal) * 100 : 0, over = pct > 100.5;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(pct))} aria-valuetext={`${Math.round(pct)}% of goal`} className="h-1.5 overflow-hidden rounded-full bg-[#e5eae6]">
      <div className={cx('h-full rounded-full', over && (limit || label === 'Calories') ? 'bg-over' : 'bg-leaf')} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

// ---------- sheets, confirmations and messages ----------
type Close = () => void;
interface Confirm { title: string; body?: ReactNode; confirm: string; cancel?: string; danger?: boolean }
interface UI { open: (render: (close: Close) => ReactNode) => void; confirm: (c: Confirm) => Promise<boolean>; toast: (text: string, action?: { label: string; run: () => void }) => void }
const Ctx = createContext<UI>(null!);
export const useUI = () => useContext(Ctx);

export function UIProvider({ children }: { children: ReactNode }) {
  const [sheets, setSheets] = useState<{ id: number; render: (close: Close) => ReactNode }[]>([]);
  const [note, setNote] = useState<{ id: number; text: string; action?: { label: string; run: () => void } }>();
  const next = useRef(0);
  const open = useCallback<UI['open']>((render) => { const id = next.current++; setSheets((s) => [...s, { id, render }]); }, []);
  const toast = useCallback<UI['toast']>((text, action) => setNote({ id: next.current++, text, action }), []);
  const confirm = useCallback<UI['confirm']>((c) => new Promise((resolve) => open((close) => {
    const done = (v: boolean) => { close(); resolve(v); };
    return (
      <Sheet title={c.title} onClose={() => done(false)} small footer={<><Button className="flex-1" onClick={() => done(false)}>{c.cancel ?? 'Cancel'}</Button><Button className="flex-1" variant={c.danger ? 'danger' : 'primary'} onClick={() => done(true)}>{c.confirm}</Button></>}>
        <div className="text-[15px] text-muted">{c.body}</div>
      </Sheet>
    );
  })), [open]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(undefined), note.action ? 7000 : 3500); return () => clearTimeout(t); }, [note]);
  const api = useMemo(() => ({ open, toast, confirm }), [open, toast, confirm]);
  return (
    <Ctx.Provider value={api}>
      {children}
      {sheets.map((s) => <div key={s.id}>{s.render(() => setSheets((all) => all.filter((x) => x.id !== s.id)))}</div>)}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(9rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 lg:bottom-6">
        {note && <div className="pointer-events-auto flex items-center gap-4 rounded-[10px] bg-ink px-4 py-3 text-sm text-white shadow-lg">{note.text}{note.action && <button type="button" className="font-semibold text-[#8fdcae]" onClick={() => { note.action!.run(); setNote(undefined); }}>{note.action.label}</button>}</div>}
      </div>
    </Ctx.Provider>
  );
}

/**
 * The tallest view seen at each width, which is the height without a keyboard. It has to be remembered, because some iPhones
 * shrink the window together with the visual viewport, so comparing those two says nothing.
 */
const tallest = new Map<number, number>();
const fullHeight = () => { const w = window.innerWidth, h = Math.max(tallest.get(w) ?? 0, window.innerHeight, window.visualViewport?.height ?? 0); tallest.set(w, h); return h; };
if (typeof window !== 'undefined') { fullHeight(); window.addEventListener('resize', fullHeight); }
/** The visual viewport shrinks when the iPhone keyboard opens; following it keeps the sheet and its buttons above the keyboard. */
function followKeyboard(d: HTMLElement) {
  const v = window.visualViewport;
  if (!v) return () => {};
  const fit = () => {
    if (v.scale > 1.01) return; // pinch zoom, not a keyboard
    d.style.setProperty('--vh', `${v.height}px`); d.style.setProperty('--vt', `${v.offsetTop}px`);
    const keyboard = fullHeight() - v.height > 150 && !!document.activeElement?.matches('input, textarea, select');
    if (keyboard !== d.hasAttribute('data-keyboard')) d.toggleAttribute('data-keyboard', keyboard);
    if (keyboard && d.contains(document.activeElement)) document.activeElement!.scrollIntoView({ block: 'nearest' });
  };
  fit(); v.addEventListener('resize', fit); v.addEventListener('scroll', fit);
  return () => { v.removeEventListener('resize', fit); v.removeEventListener('scroll', fit); };
}

/** Slides up from the bottom on phones, a centred dialog on larger screens. Closing it in any way discards what was typed. */
export function Sheet({ title, onClose, onSubmit, footer, children, small, wide }: { title: string; onClose: Close; onSubmit?: () => void; footer?: ReactNode; children: ReactNode; small?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId(), close = useRef(onClose), pressed = useRef(false), drag = useRef<number>(undefined);
  close.current = onClose;
  useEffect(() => {
    const d = ref.current!, back = document.activeElement as HTMLElement | null;
    d.showModal();
    (d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus(); // showModal() would otherwise focus the Close button
    document.documentElement.style.overflow = 'hidden';
    const unfollow = followKeyboard(d), unregister = registerSheet({ close: () => close.current() });
    return () => { unfollow(); unregister(); d.close(); if (!document.querySelector('dialog[open]')) document.documentElement.style.overflow = ''; back?.focus?.({ preventScroll: true }); };
  }, []);
  // Pull the title bar down to dismiss, as in native sheets.
  const move = (e: PointerEvent) => { if (drag.current !== undefined) ref.current!.style.transform = `translateY(${Math.max(0, e.clientY - drag.current)}px)`; };
  const drop = (e: PointerEvent, cancelled = false) => { if (drag.current === undefined) return; const far = e.clientY - drag.current > 90; drag.current = undefined; ref.current!.style.transform = ''; if (far && !cancelled) onClose(); };
  return (
    <dialog ref={ref} tabIndex={-1} aria-labelledby={id} className={cx('sheet', small && 'small', wide && 'wide')} onCancel={(e) => { e.preventDefault(); if (e.target === ref.current) onClose(); }}
      // The form fills the dialog, so an event on the dialog itself is outside it. Both ends must be outside: selecting text can end there.
      onPointerDown={(e) => { pressed.current = e.target === ref.current; }} onClick={(e) => { if (pressed.current && e.target === ref.current) onClose(); }}>
      <form noValidate className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); onSubmit?.(); }}>
        <div className="sheet-head border-b border-line bg-white" onPointerDown={(e) => { if (!matchMedia('(max-width: 767px)').matches || (e.target as Element).closest('button')) return; drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move} onPointerUp={drop} onPointerCancel={(e) => drop(e, true)}>
          <div aria-hidden className="mx-auto h-1 w-9 translate-y-1.5 rounded-full bg-[#cfd6d0] md:hidden" />
          <div className="flex items-center gap-1 px-2 py-1.5">
            <h2 id={id} className={cx('min-w-0 flex-1 truncate px-2 text-lg font-semibold md:px-3', small && 'py-2')}>{title}</h2>
            {!small && <IconButton label="Close" onClick={onClose}><X size={22} /></IconButton>}
          </div>
        </div>
        <div className="sheet-body min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 md:p-5">{children}</div>
        {footer && <div className="sheet-foot flex items-center gap-3 border-t border-line bg-white px-4 pt-3">{footer}</div>}
      </form>
    </dialog>
  );
}
export const FAB = 'fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 grid size-14 place-items-center rounded-full bg-leaf text-white shadow-lg lg:hidden';
export const errorText = (e: unknown) => `Could not save: ${e instanceof Error ? e.message : String(e)}`;
