import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Plus, ScanBarcode, Zap } from 'lucide-react';
import { useRef, useState } from 'react';
import { entriesBetween, entriesFor, getSettings } from '../db/repo';
import { addDays, fmtDate, isISODate, range, relativeDay, today, weekStart } from '../lib/date';
import { amountLabel, fmt, fmtU } from '../lib/format';
import { sumNutrients, type Sum } from '../lib/nutrition';
import { go } from '../lib/route';
import { MEALS, MEAL_LABEL, NUTRIENTS, NUTRIENT_KEYS, type DiaryEntry, type Meal, type Nutrients } from '../lib/types';
import { EditEntry, QuickAdd } from '../components/diaryForms';
import { AddFood } from '../components/FoodPicker';
import { BackupReminder, InstallHint } from '../components/Status';
import { Bar, Button, cx, IconButton, useLive, useUI } from '../components/ui';

export const openDay = (date: string) => go('diary', { date });

export function Diary({ params }: { params: URLSearchParams }) {
  const p = params.get('date'), date = isISODate(p) ? p : today();
  const entries = useLive(() => entriesFor(date), [date]), goals = useLive(getSettings, [])?.goals ?? {};
  const day = sumNutrients(entries ?? []);
  return (
    <div className="mx-auto max-w-6xl">
      <DateBar date={date} />
      <WeekStrip date={date} goal={goals.calories} />
      <InstallHint />
      <BackupReminder />
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Totals sum={day} goals={goals} className="lg:hidden" />
        <div className="space-y-4">{MEALS.map((m) => <MealCard key={m} meal={m} date={date} entries={entries?.filter((e) => e.meal === m) ?? []} />)}</div>
        <aside className="space-y-4 lg:sticky lg:top-6" aria-label="Daily summary"><Totals sum={day} goals={goals} className="max-lg:hidden" /><Details sum={day} goals={goals} count={entries?.length ?? 0} /></aside>
      </div>
    </div>
  );
}

function DateBar({ date }: { date: string }) {
  return (
    <div className="flex items-center gap-1">
      <IconButton label="Previous day" onClick={() => openDay(addDays(date, -1))}><ChevronLeft /></IconButton>
      <label className="relative flex min-w-0 cursor-pointer items-center gap-2 rounded-[10px] px-2 py-1 focus-within:outline-2 focus-within:outline-leaf hover:bg-black/5">
        <span className="min-w-0"><h1 className="text-xl leading-tight font-semibold">{relativeDay(date)}</h1><span className="block text-sm text-muted">{fmtDate(date)}</span></span>
        <CalendarDays size={20} className="shrink-0 text-leaf" />
        <input type="date" aria-label="Choose date" value={date} onChange={(e) => isISODate(e.target.value) && openDay(e.target.value)} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the browser opens its own */ } }} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </label>
      <IconButton label="Next day" onClick={() => openDay(addDays(date, 1))}><ChevronRight /></IconButton>
      {date !== today() && <Button variant="ghost" className="ml-auto" onClick={() => openDay(today())}>Today</Button>}
    </div>
  );
}

function WeekStrip({ date, goal }: { date: string; goal?: number }) {
  const from = useRef(0), start = weekStart(date), days = range(start, 7), now = today();
  const by = useLive(async () => { const m: Record<string, DiaryEntry[]> = {}; for (const e of await entriesBetween(start, addDays(start, 6))) (m[e.date] ??= []).push(e); return m; }, [start]);
  return (
    <nav aria-label="Week overview" className="card mt-3 flex touch-pan-y items-stretch p-1.5"
      onTouchStart={(e) => { from.current = e.touches[0].clientX; }} onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - from.current; if (Math.abs(dx) > 60) { e.preventDefault(); openDay(addDays(date, dx > 0 ? -7 : 7)); } }}>
      <IconButton label="Previous week" onClick={() => openDay(addDays(date, -7))} className="max-sm:h-auto max-sm:w-8 sm:my-auto"><ChevronLeft size={20} /></IconButton>
      <ol className="grid min-w-0 flex-1 grid-cols-7">
        {days.map((d) => {
          const list = by?.[d], cal = list && sumNutrients(list).totals.calories, on = d === date;
          return (
            <li key={d}><button type="button" onClick={() => openDay(d)} aria-current={on ? 'date' : undefined}
              aria-label={`${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}: ${list ? (cal === undefined ? 'logged, calories unknown' : fmtU(cal, 'calories')) : 'no entries'}`}
              className={cx('flex w-full flex-col items-center gap-0.5 rounded-[10px] py-2', on ? 'bg-leaf-soft ring-1 ring-leaf' : 'hover:bg-canvas', !list && 'text-muted')}>
              <span className={cx('text-xs', d === now && 'font-semibold text-leaf-dark')}>{fmtDate(d, { weekday: 'short' })}</span>
              <span className={cx('num grid size-8 place-items-center rounded-full text-[15px] font-semibold', list ? 'bg-leaf text-white' : 'border border-dashed border-[#b4beb7]')}>{Number(d.slice(8))}</span>
              <span className="num text-xs">{list ? fmt(cal, 'calories') : <span aria-hidden>–</span>}</span>
              {list && goal ? <span className="w-8"><Bar label="Calories" value={cal} goal={goal} /></span> : <span className="h-1.5" />}
            </button></li>
          );
        })}
      </ol>
      <IconButton label="Next week" onClick={() => openDay(addDays(date, 7))} className="max-sm:h-auto max-sm:w-8 sm:my-auto"><ChevronRight size={20} /></IconButton>
    </nav>
  );
}

function Totals({ sum, goals, className }: { sum: Sum; goals: Nutrients; className?: string }) {
  const eaten = sum.totals.calories ?? 0, goal = goals.calories, left = goal === undefined ? undefined : goal - eaten;
  return (
    <section className={cx('card p-4', className)} aria-label="Calories and macros">
      <div className="flex items-end justify-between gap-3">
        <div><p className="num text-3xl leading-none font-semibold" data-testid="day-calories">{fmt(eaten, 'calories')}</p><p className="mt-1 text-sm text-muted">kcal eaten{goal !== undefined && ` of ${fmt(goal, 'calories')}`}</p></div>
        {left !== undefined && <div className="text-right"><p className={cx('num text-xl leading-none font-semibold', left < 0 ? 'text-warn' : 'text-leaf-dark')} data-testid="remaining">{fmt(Math.abs(left), 'calories')}</p><p className="mt-1 text-sm text-muted">{left < 0 ? 'kcal over goal' : 'kcal remaining'}</p></div>}
      </div>
      <div className="mt-3"><Bar label="Calories" value={eaten} goal={goal} /></div>
      <div className="mt-4 grid grid-cols-3 gap-4">
        {(['protein', 'carbs', 'fat'] as const).map((k) => <div key={k}><p className="text-[13px] text-muted">{NUTRIENTS[k].short}</p><p className="num mb-1.5 text-[15px] font-semibold">{fmt(sum.totals[k])}<span className="font-normal text-muted">{goals[k] !== undefined ? ` / ${fmt(goals[k])}` : ''} g</span></p><Bar label={NUTRIENTS[k].label} value={sum.totals[k]} goal={goals[k]} /></div>)}
      </div>
    </section>
  );
}

function Details({ sum, goals, count }: { sum: Sum; goals: Nutrients; count: number }) {
  const gaps = count > 0 && NUTRIENT_KEYS.some((k) => sum.incomplete.includes(k));
  return (
    <section className="card p-4" aria-label="Nutrition summary">
      <h2 className="font-semibold">Nutrition summary</h2>
      <ul className="mt-2 divide-y divide-line">
        {NUTRIENT_KEYS.map((k) => {
          const v = sum.totals[k], g = goals[k], n = NUTRIENTS[k], gap = count > 0 && sum.incomplete.includes(k);
          return (
            <li key={k} className={cx('py-2', n.sub && 'pl-3')}>
              <div className="num flex justify-between gap-2 text-sm"><span className={cx(n.sub && 'text-muted')}>{n.label}</span><span className="font-medium">{fmt(v, k)}{gap && v !== undefined && <abbr title="Some entries have no value for this nutrient" className="no-underline">*</abbr>}<span className="font-normal text-muted">{g !== undefined && ` / ${fmt(g, k)}`} {n.unit}</span></span></div>
              {g !== undefined && <div className="mt-1.5"><Bar label={n.label} value={v} goal={g} limit={n.limit} /></div>}
              {g !== undefined && v !== undefined && n.limit && v > g && <p className="mt-1 text-[13px] text-warn">{fmtU(v - g, k)} over your limit</p>}
            </li>
          );
        })}
      </ul>
      {gaps && <p className="mt-2 text-[13px] text-muted">* or –: some entries have no value for this nutrient, so the real total may be higher.</p>}
    </section>
  );
}

const FOLDED = 'collapsed-meals';
const folded = (): string[] => { try { return JSON.parse(localStorage.getItem(FOLDED) ?? '[]'); } catch { return []; } };
function MealCard({ meal, date, entries }: { meal: Meal; date: string; entries: DiaryEntry[] }) {
  const { open } = useUI(), [shut, setShut] = useState(() => folded().includes(meal));
  const { totals } = sumNutrients(entries), title = MEAL_LABEL[meal];
  const toggle = () => { const n = !shut; setShut(n); try { localStorage.setItem(FOLDED, JSON.stringify(n ? [...folded(), meal] : folded().filter((m) => m !== meal))); } catch { /* only a display preference */ } };
  return (
    <section className="card overflow-hidden" aria-label={title} data-meal={meal}>
      <button type="button" aria-expanded={!shut} onClick={toggle} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas">
        <span className="min-w-0 flex-1"><h2 className="text-[17px] font-semibold">{title}</h2>
          <span className="num text-[13px] text-muted">{entries.length ? `Protein ${fmt(totals.protein)} g · Carbs ${fmt(totals.carbs)} g · Fat ${fmt(totals.fat)} g` : 'Nothing logged'}</span></span>
        {entries.length > 0 && <span className="num text-right font-semibold">{fmt(totals.calories, 'calories')}<span className="ml-1 text-[13px] font-normal text-muted">kcal</span></span>}
        <ChevronDown size={18} className={cx('shrink-0 text-muted transition-transform', !shut && 'rotate-180')} />
      </button>
      {!shut && entries.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {entries.map((e) => (
            <li key={e.id}><button type="button" onClick={() => open((c) => <EditEntry entry={e} close={c} />)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-leaf-soft" data-testid="entry">
              <span className="min-w-0 flex-1"><span className="block text-[15px] break-words">{e.name}</span><span className="num block text-[13px] text-muted">{[amountLabel(e.quantity, e.unit, e.serving), e.brand].filter(Boolean).join(' · ')}</span></span>
              <span className="num shrink-0 text-right"><span className="block text-[15px] font-medium">{fmt(e.consumed.calories, 'calories')}</span><span className="block text-xs text-muted">P {fmt(e.consumed.protein)} · C {fmt(e.consumed.carbs)} · F {fmt(e.consumed.fat)}</span></span>
            </button></li>
          ))}
        </ul>
      )}
      {!shut && (
        <div className="flex border-t border-line">
          <button type="button" onClick={() => open((c) => <AddFood date={date} meal={meal} close={c} />)} className="flex min-h-12 flex-1 items-center justify-center gap-2 text-[15px] font-medium text-leaf-dark hover:bg-leaf-soft"><Plus size={18} />Add Food</button>
          <button type="button" onClick={() => open((c) => <QuickAdd date={date} meal={meal} close={c} />)} className="flex min-h-12 flex-1 items-center justify-center gap-2 border-l border-line text-[15px] font-medium text-leaf-dark hover:bg-leaf-soft"><Zap size={18} />Quick Add</button>
          <button type="button" aria-label={`Scan barcode for ${title}`} title="Scan barcode" onClick={() => go('scan', { date, meal })} className="grid min-h-12 w-14 place-items-center border-l border-line text-leaf-dark hover:bg-leaf-soft"><ScanBarcode size={20} /></button>
        </div>
      )}
    </section>
  );
}
